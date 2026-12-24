"""Validate an AdaptGraph course pack against JSON Schemas and DAG invariants."""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict, deque
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator

REPO_ROOT = Path(__file__).resolve().parents[2]
SCHEMA_PATH = REPO_ROOT / "contracts" / "course-pack.schema.json"


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _validate_def(schema_doc: dict[str, Any], def_name: str, payload: Any, label: str) -> list[str]:
    subschema = {
        "$schema": schema_doc["$schema"],
        "$ref": f"#/$defs/{def_name}",
        "$defs": schema_doc["$defs"],
    }
    validator = Draft202012Validator(subschema)
    errors = []
    for err in sorted(validator.iter_errors(payload), key=lambda e: list(e.path)):
        loc = ".".join(str(p) for p in err.path) or "<root>"
        errors.append(f"{label}: schema error at {loc}: {err.message}")
    return errors


def validate_course_pack(pack_dir: Path, *, require_complete: bool = False) -> list[str]:
    """Return a list of validation error messages (empty list means valid)."""
    errors: list[str] = []
    if not pack_dir.is_dir():
        return [f"Course pack directory not found: {pack_dir}"]

    schema_doc = _load_json(SCHEMA_PATH)
    required_files = ["course.json", "course_outcomes.json", "concepts.json", "edges.json"]
    for name in required_files:
        if not (pack_dir / name).is_file():
            errors.append(f"Missing required file: {pack_dir / name}")
    if errors:
        return errors

    course = _load_json(pack_dir / "course.json")
    outcomes = _load_json(pack_dir / "course_outcomes.json")
    concepts = _load_json(pack_dir / "concepts.json")
    edges = _load_json(pack_dir / "edges.json")

    errors.extend(_validate_def(schema_doc, "course", course, "course.json"))
    errors.extend(_validate_def(schema_doc, "course_outcomes", outcomes, "course_outcomes.json"))
    errors.extend(_validate_def(schema_doc, "concepts", concepts, "concepts.json"))
    errors.extend(_validate_def(schema_doc, "edges", edges, "edges.json"))
    if errors:
        return errors

    # Check outcome uniqueness
    co_codes = [item["code"] for item in outcomes]
    if len(co_codes) != len(set(co_codes)):
        errors.append("course_outcomes.json: duplicate CO codes found")
    co_set = set(co_codes)

    # Check concept uniqueness and CO references
    concept_map: dict[str, dict[str, Any]] = {}
    for item in concepts:
        cid = item["concept_id"]
        if cid in concept_map:
            errors.append(f"concepts.json: duplicate concept_id '{cid}'")
        concept_map[cid] = item
        for co in item["co_ids"]:
            if co not in co_set:
                errors.append(f"concepts.json: '{cid}' references unknown CO '{co}'")

    # Check edges: existence, no self-loops, no duplicates, strict tier order, acyclicity
    seen_edges: set[tuple[str, str]] = set()
    indegree: dict[str, int] = {cid: 0 for cid in concept_map}
    adj: dict[str, list[str]] = defaultdict(list)

    for edge in edges:
        src = edge["prereq_id"]
        dst = edge["concept_id"]
        if src not in concept_map:
            errors.append(f"edges.json: unknown prereq_id '{src}'")
            continue
        if dst not in concept_map:
            errors.append(f"edges.json: unknown concept_id '{dst}'")
            continue
        if src == dst:
            errors.append(f"edges.json: self-loop on '{src}'")
            continue
        pair = (src, dst)
        if pair in seen_edges:
            errors.append(f"edges.json: duplicate edge '{src} -> {dst}'")
            continue
        seen_edges.add(pair)
        if concept_map[src]["tier"] >= concept_map[dst]["tier"]:
            errors.append(
                f"edges.json: edge '{src}' (tier {concept_map[src]['tier']}) -> "
                f"'{dst}' (tier {concept_map[dst]['tier']}) violates strict tier ordering"
            )
        adj[src].append(dst)
        indegree[dst] += 1

    # Kahn's algorithm cycle check
    queue = deque(cid for cid, deg in indegree.items() if deg == 0)
    visited = 0
    while queue:
        node = queue.popleft()
        visited += 1
        for nxt in adj[node]:
            indegree[nxt] -= 1
            if indegree[nxt] == 0:
                queue.append(nxt)
    if visited != len(concept_map):
        errors.append("edges.json: cycle detected in prerequisite DAG")

    # Validate question files if present
    questions_dir = pack_dir / "questions"
    seen_qids: set[str] = set()
    question_counts: dict[str, Counter[str]] = defaultdict(Counter)

    if questions_dir.is_dir():
        for qfile in sorted(questions_dir.glob("*.json")):
            payload = _load_json(qfile)
            file_errors = _validate_def(schema_doc, "question_file", payload, qfile.name)
            errors.extend(file_errors)
            if file_errors:
                continue

            expected_cid = payload["concept_id"]
            if expected_cid not in concept_map:
                errors.append(f"{qfile.name}: unknown concept_id '{expected_cid}'")
            if qfile.stem != expected_cid:
                errors.append(
                    f"{qfile.name}: filename stem '{qfile.stem}' "
                    f"does not match concept_id '{expected_cid}'"
                )

            for q in payload["questions"]:
                qid = q["id"]
                if qid in seen_qids:
                    errors.append(f"{qfile.name}: duplicate question id '{qid}'")
                seen_qids.add(qid)
                if q["concept_id"] != expected_cid:
                    errors.append(
                        f"{qfile.name}: question '{qid}' concept_id "
                        f"'{q['concept_id']}' != '{expected_cid}'"
                    )
                for co in q["co_ids"]:
                    if co not in co_set:
                        errors.append(
                            f"{qfile.name}: question '{qid}' references unknown CO '{co}'"
                        )
                if q["format"] in ("mcq", "complexity"):
                    opt_ids = [opt["id"] for opt in q["options"]]
                    if len(opt_ids) != len(set(opt_ids)):
                        errors.append(f"{qfile.name}: question '{qid}' has duplicate option IDs")
                    if q["correct_option_id"] not in opt_ids:
                        errors.append(
                            f"{qfile.name}: question '{qid}' correct_option_id "
                            f"'{q['correct_option_id']}' missing from options"
                        )
                if "code_snippet" in q and q.get("code_language") not in ("cpp17", "c11"):
                    errors.append(
                        f"{qfile.name}: question '{qid}' includes code_snippet "
                        "without code_language (cpp17|c11)"
                    )
                question_counts[expected_cid][q["difficulty"]] += 1

    if require_complete:
        for cid in sorted(concept_map):
            counts = question_counts[cid]
            total = sum(counts.values())
            if total < 6:
                errors.append(
                    f"Incomplete question bank for '{cid}': found {total}, "
                    "require >= 6 (2 easy, 2 medium, 2 hard)"
                )
            for diff in ("easy", "medium", "hard"):
                if counts[diff] < 2:
                    errors.append(
                        f"Incomplete difficulty balance for '{cid}': "
                        f"{diff}={counts[diff]}, require >= 2"
                    )

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate an AdaptGraph course pack directory.")
    parser.add_argument("pack_dir", type=Path, help="Path to course pack (e.g., data/courses/ds)")
    parser.add_argument(
        "--require-complete",
        action="store_true",
        help="Require >= 6 questions per concept (2 easy, 2 medium, 2 hard).",
    )
    args = parser.parse_args()
    errors = validate_course_pack(args.pack_dir.resolve(), require_complete=args.require_complete)
    if errors:
        for msg in errors:
            print(f"ERROR: {msg}", file=sys.stderr)
        print(f"Validation failed with {len(errors)} error(s).", file=sys.stderr)
        return 1
    mode = "complete" if args.require_complete else "structure"
    print(f"Course pack '{args.pack_dir}' passed ({mode} check).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
