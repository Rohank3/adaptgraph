"""Idempotent CLI seed loader for AdaptGraph course packs (e.g. data/courses/ds)."""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict, deque
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db.session import create_engine_for_url
from app.models.course import Concept, Course, CourseOutcome, Prerequisite, Question

REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_PACK_DIR = REPO_ROOT / "data" / "courses" / "ds"
DEFAULT_SCHEMA_PATH = REPO_ROOT / "contracts" / "course-pack.schema.json"


class SeedValidationError(ValueError):
    """Raised when a course pack fails schema or referential validation."""


@dataclass(frozen=True)
class SeedSummary:
    course_slug: str
    outcomes_count: int
    concepts_count: int
    edges_count: int
    questions_count: int


def _load_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise SeedValidationError(f"Invalid JSON in {path}: {exc}") from exc


def _validate_def(
    schema_doc: dict[str, Any], def_name: str, payload: Any, label: str
) -> None:
    subschema = {
        "$schema": schema_doc["$schema"],
        "$ref": f"#/$defs/{def_name}",
        "$defs": schema_doc["$defs"],
    }
    validator = Draft202012Validator(subschema)
    errors = sorted(validator.iter_errors(payload), key=lambda e: list(e.path))
    if errors:
        first = errors[0]
        loc = ".".join(str(p) for p in first.path) or "<root>"
        raise SeedValidationError(f"{label}: schema error at {loc}: {first.message}")


def _validate_dag(
    concept_map: dict[str, dict[str, Any]], edges: list[dict[str, Any]]
) -> None:
    seen_edges: set[tuple[str, str]] = set()
    indegree: dict[str, int] = {cid: 0 for cid in concept_map}
    adj: dict[str, list[str]] = defaultdict(list)

    for edge in edges:
        src = edge["prereq_id"]
        dst = edge["concept_id"]
        if src not in concept_map:
            raise SeedValidationError(f"edges.json: unknown prereq_id '{src}'")
        if dst not in concept_map:
            raise SeedValidationError(f"edges.json: unknown concept_id '{dst}'")
        if src == dst:
            raise SeedValidationError(f"edges.json: self-loop on '{src}'")
        pair = (src, dst)
        if pair in seen_edges:
            raise SeedValidationError(f"edges.json: duplicate edge '{src} -> {dst}'")
        seen_edges.add(pair)
        adj[src].append(dst)
        indegree[dst] += 1

    queue: deque[str] = deque(cid for cid, deg in indegree.items() if deg == 0)
    visited = 0
    while queue:
        node = queue.popleft()
        visited += 1
        for nxt in adj[node]:
            indegree[nxt] -= 1
            if indegree[nxt] == 0:
                queue.append(nxt)

    if visited != len(concept_map):
        raise SeedValidationError("edges.json: cycle detected in prerequisite DAG")


def _extract_answer_key(question: dict[str, Any]) -> dict[str, Any]:
    fmt = question["format"]
    if fmt in {"mcq", "complexity"}:
        return {"correct_option_id": question["correct_option_id"]}
    if fmt == "trace_output":
        return {
            "expected_answer": question["expected_answer"],
            "normalize": question["normalize"],
        }
    if fmt == "fill_blank":
        return {
            "accepted_answers": question["accepted_answers"],
            "normalize": question.get("normalize", "exact_case_insensitive"),
        }
    raise SeedValidationError(f"Unsupported question format '{fmt}' in '{question['id']}'")


def load_course_pack(
    session: Session,
    pack_dir: Path = DEFAULT_PACK_DIR,
    schema_path: Path = DEFAULT_SCHEMA_PATH,
) -> SeedSummary:
    """Validate and idempotently seed a course pack into the database."""
    if not pack_dir.is_dir():
        raise SeedValidationError(f"Course pack directory not found: {pack_dir}")
    if not schema_path.is_file():
        raise SeedValidationError(f"Course pack schema not found: {schema_path}")

    for filename in ("course.json", "course_outcomes.json", "concepts.json", "edges.json"):
        if not (pack_dir / filename).is_file():
            raise SeedValidationError(f"Missing required file: {pack_dir / filename}")

    schema_doc: dict[str, Any] = _load_json(schema_path)
    course_data: dict[str, Any] = _load_json(pack_dir / "course.json")
    outcomes_data: list[dict[str, Any]] = _load_json(pack_dir / "course_outcomes.json")
    concepts_data: list[dict[str, Any]] = _load_json(pack_dir / "concepts.json")
    edges_data: list[dict[str, Any]] = _load_json(pack_dir / "edges.json")

    _validate_def(schema_doc, "course", course_data, "course.json")
    _validate_def(schema_doc, "course_outcomes", outcomes_data, "course_outcomes.json")
    _validate_def(schema_doc, "concepts", concepts_data, "concepts.json")
    _validate_def(schema_doc, "edges", edges_data, "edges.json")

    co_codes = [item["code"] for item in outcomes_data]
    if len(co_codes) != len(set(co_codes)):
        raise SeedValidationError("course_outcomes.json: duplicate CO codes found")
    co_set = set(co_codes)

    concept_map: dict[str, dict[str, Any]] = {}
    for item in concepts_data:
        cid = item["concept_id"]
        if cid in concept_map:
            raise SeedValidationError(f"concepts.json: duplicate concept_id '{cid}'")
        for co in item["co_ids"]:
            if co not in co_set:
                raise SeedValidationError(f"concepts.json: '{cid}' references unknown CO '{co}'")
        concept_map[cid] = item

    _validate_dag(concept_map, edges_data)

    question_items: list[dict[str, Any]] = []
    seen_qids: set[str] = set()
    questions_dir = pack_dir / "questions"
    if questions_dir.is_dir():
        for qfile in sorted(questions_dir.glob("*.json")):
            qpayload: dict[str, Any] = _load_json(qfile)
            _validate_def(schema_doc, "question_file", qpayload, qfile.name)
            file_cid = qpayload["concept_id"]
            if qfile.stem != file_cid:
                raise SeedValidationError(
                    f"{qfile.name}: filename stem '{qfile.stem}' must match concept_id '{file_cid}'"
                )
            if file_cid not in concept_map:
                raise SeedValidationError(
                    f"{qfile.name}: concept_id '{file_cid}' not found in concepts.json"
                )
            for q in qpayload["questions"]:
                qid = q["id"]
                if qid in seen_qids:
                    raise SeedValidationError(f"{qfile.name}: duplicate question id '{qid}'")
                if q["concept_id"] != file_cid:
                    raise SeedValidationError(
                        f"{qfile.name}: question '{qid}' concept_id mismatch"
                    )
                for co in q["co_ids"]:
                    if co not in co_set:
                        raise SeedValidationError(
                            f"{qfile.name}: question '{qid}' references unknown CO '{co}'"
                        )
                if q["format"] in {"mcq", "complexity"}:
                    option_ids = {opt["id"] for opt in q["options"]}
                    if q["correct_option_id"] not in option_ids:
                        raise SeedValidationError(
                            f"{qfile.name}: question '{qid}' correct_option_id "
                            f"'{q['correct_option_id']}' not in options"
                        )
                seen_qids.add(qid)
                question_items.append(q)

    # Upsert course
    config_json: dict[str, Any] = {
        "bkt_defaults": course_data["bkt_defaults"],
        "thresholds": course_data["thresholds"],
    }
    course = session.scalar(select(Course).where(Course.slug == course_data["slug"]))
    if course is None:
        course = Course(
            slug=course_data["slug"],
            title=course_data["title"],
            version=course_data["version"],
            description=course_data["description"],
            default_code_language=course_data.get("default_code_language"),
            config_json=config_json,
        )
        session.add(course)
        session.flush()
    else:
        course.title = course_data["title"]
        course.version = course_data["version"]
        course.description = course_data["description"]
        course.default_code_language = course_data.get("default_code_language")
        course.config_json = config_json

    # Upsert course outcomes
    existing_outcomes = {
        co.code: co
        for co in session.scalars(
            select(CourseOutcome).where(CourseOutcome.course_id == course.id)
        )
    }
    for item in outcomes_data:
        existing_co = existing_outcomes.get(item["code"])
        if existing_co is None:
            session.add(
                CourseOutcome(
                    course_id=course.id,
                    code=item["code"],
                    description=item["description"],
                )
            )
        else:
            existing_co.description = item["description"]

    # Upsert concepts
    existing_concepts = {
        c.slug: c
        for c in session.scalars(select(Concept).where(Concept.course_id == course.id))
    }
    concept_models: dict[str, Concept] = {}
    for item in concepts_data:
        slug = item["concept_id"]
        concept = existing_concepts.get(slug)
        if concept is None:
            concept = Concept(
                course_id=course.id,
                slug=slug,
                title=item["title"],
                description=item["description"],
                tier=item["tier"],
                study_note_md=item.get("study_note_md"),
                co_ids_json=item["co_ids"],
            )
            session.add(concept)
            session.flush()
        else:
            concept.title = item["title"]
            concept.description = item["description"]
            concept.tier = item["tier"]
            concept.study_note_md = item.get("study_note_md")
            concept.co_ids_json = item["co_ids"]
        concept_models[slug] = concept

    # Sync prerequisite edges
    course_concept_ids = {c.id for c in concept_models.values()}
    desired_pairs = {
        (concept_models[e["concept_id"]].id, concept_models[e["prereq_id"]].id)
        for e in edges_data
    }
    existing_prereqs = list(
        session.scalars(
            select(Prerequisite).where(Prerequisite.concept_id.in_(course_concept_ids))
        )
    )
    existing_pairs = {(p.concept_id, p.prereq_id): p for p in existing_prereqs}
    for pair, prereq_row in existing_pairs.items():
        if pair not in desired_pairs:
            session.delete(prereq_row)
    for concept_pk, prereq_pk in desired_pairs:
        if (concept_pk, prereq_pk) not in existing_pairs:
            session.add(Prerequisite(concept_id=concept_pk, prereq_id=prereq_pk))

    # Upsert questions
    existing_questions = {
        q.id: q
        for q in session.scalars(select(Question).where(Question.course_id == course.id))
    }
    for q in question_items:
        concept_pk = concept_models[q["concept_id"]].id
        answer_key = _extract_answer_key(q)
        existing_q = existing_questions.get(q["id"])
        if existing_q is None:
            session.add(
                Question(
                    id=q["id"],
                    course_id=course.id,
                    concept_id=concept_pk,
                    difficulty=q["difficulty"],
                    format=q["format"],
                    prompt=q["prompt"],
                    code_snippet=q.get("code_snippet"),
                    code_language=q.get("code_language"),
                    options_json=q.get("options"),
                    answer_key_json=answer_key,
                    solution_explanation=q["solution_explanation"],
                    co_ids_json=q["co_ids"],
                    tags_json=q.get("tags", []),
                )
            )
        else:
            existing_q.concept_id = concept_pk
            existing_q.difficulty = q["difficulty"]
            existing_q.format = q["format"]
            existing_q.prompt = q["prompt"]
            existing_q.code_snippet = q.get("code_snippet")
            existing_q.code_language = q.get("code_language")
            existing_q.options_json = q.get("options")
            existing_q.answer_key_json = answer_key
            existing_q.solution_explanation = q["solution_explanation"]
            existing_q.co_ids_json = q["co_ids"]
            existing_q.tags_json = q.get("tags", [])

    session.commit()
    return SeedSummary(
        course_slug=course.slug,
        outcomes_count=len(outcomes_data),
        concepts_count=len(concepts_data),
        edges_count=len(edges_data),
        questions_count=len(question_items),
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Idempotently seed an AdaptGraph course pack into the database.",
    )
    parser.add_argument(
        "--pack-dir",
        type=Path,
        default=DEFAULT_PACK_DIR,
        help=f"Path to course pack directory (default: {DEFAULT_PACK_DIR})",
    )
    parser.add_argument(
        "--schema-path",
        type=Path,
        default=DEFAULT_SCHEMA_PATH,
        help=f"Path to course-pack JSON schema (default: {DEFAULT_SCHEMA_PATH})",
    )
    parser.add_argument(
        "--database-url",
        type=str,
        default="",
        help="Override DATABASE_URL from environment/.env",
    )
    args = parser.parse_args(argv)

    db_url = args.database_url or get_settings().database_url
    engine = create_engine_for_url(db_url)
    try:
        with Session(engine) as session:
            summary = load_course_pack(
                session, pack_dir=args.pack_dir, schema_path=args.schema_path
            )
    except SeedValidationError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    finally:
        engine.dispose()

    print(
        f"Seeded course '{summary.course_slug}': "
        f"{summary.outcomes_count} outcomes, "
        f"{summary.concepts_count} concepts, "
        f"{summary.edges_count} prerequisites, "
        f"{summary.questions_count} questions."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
