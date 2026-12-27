"""Stateless Judge Sandbox routes (Routes 12-16)."""

from __future__ import annotations

import csv
import io
import json
from collections import defaultdict
from collections.abc import AsyncGenerator
from functools import lru_cache
from pathlib import Path
from typing import Any, cast

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import ValidationError
from sqlalchemy import select
from starlette.formparsers import MultiPartException, MultiPartParser

from app.api.deps import DbSession, EngineDep
from app.api.engine_port import AttemptMode, Difficulty, EnginePort
from app.api.grading import grade_question_answer
from app.api.services import (
    get_bkt_and_thresholds,
    load_course_graph_nodes,
    to_public_question,
)
from app.models.course import Concept, Course, Question
from app.schemas.course import PublicQuestionSchema
from app.schemas.sandbox import (
    BKTOverridesSchema,
    SandboxGradeRequest,
    SandboxGradeResponse,
    SandboxGradeResultItem,
    SandboxPresetItem,
    SandboxPresetsResponse,
    SandboxQuestionsRequest,
    SandboxQuestionsResponse,
    SandboxReplayAttemptItem,
    SandboxReplayRequest,
    SandboxSimulateRequest,
)

router = APIRouter(prefix="/sandbox", tags=["sandbox"])

MAX_UPLOAD_BYTES = 1_048_576  # 1 MB
MAX_REPLAY_ROWS = 5_000
REPO_ROOT = Path(__file__).resolve().parents[3]
PRESETS_FIXTURE_PATH = REPO_ROOT / "data" / "fixtures" / "presets.json"


@lru_cache(maxsize=1)
def _load_sandbox_presets() -> tuple[SandboxPresetItem, ...]:
    raw = json.loads(PRESETS_FIXTURE_PATH.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise RuntimeError(f"Expected JSON array in {PRESETS_FIXTURE_PATH}.")
    return tuple(SandboxPresetItem.model_validate(item) for item in raw)


def _apply_bkt_overrides(
    course: Course, overrides: BKTOverridesSchema, engine: EnginePort
) -> tuple[Any, float, float]:
    base_params, base_weak, base_mastered = get_bkt_and_thresholds(course, engine)
    params = engine.make_bkt_params(
        p_init=overrides.p_init if overrides.p_init is not None else base_params.p_init,
        p_transit=(
            overrides.p_transit
            if overrides.p_transit is not None
            else base_params.p_transit
        ),
        p_guess=overrides.p_guess if overrides.p_guess is not None else base_params.p_guess,
        p_slip=overrides.p_slip if overrides.p_slip is not None else base_params.p_slip,
    )
    weak_below = (
        overrides.weak_below if overrides.weak_below is not None else base_weak
    )
    mastered_at = (
        overrides.mastered_at if overrides.mastered_at is not None else base_mastered
    )
    if weak_below >= mastered_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="weak_below must be strictly less than mastered_at.",
        )
    return params, weak_below, mastered_at


def _parse_bool(raw: str, field_name: str, row_num: int) -> bool:
    norm = raw.strip().lower()
    if norm in {"true", "1", "yes"}:
        return True
    if norm in {"false", "0", "no"}:
        return False
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=f"Row {row_num}: invalid boolean '{raw}' for '{field_name}'.",
    )


def _parse_csv_replay(raw_bytes: bytes) -> SandboxReplayRequest:
    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="CSV upload must be valid UTF-8.",
        ) from exc

    try:
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="CSV upload is missing a header row.",
            )

        required_cols = {"concept_id", "difficulty", "is_correct"}
        missing_cols = required_cols - set(reader.fieldnames)
        if missing_cols:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"CSV missing required column(s): {', '.join(sorted(missing_cols))}",
            )

        items: list[SandboxReplayAttemptItem] = []
        for row_num, row in enumerate(reader, start=2):
            if len(items) >= MAX_REPLAY_ROWS:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"CSV exceeds maximum row limit of {MAX_REPLAY_ROWS}.",
                )
            if None in row:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Row {row_num}: unexpected extra columns in CSV.",
                )
            is_correct = _parse_bool(str(row.get("is_correct") or ""), "is_correct", row_num)
            skipped_raw = row.get("skipped")
            skipped = (
                _parse_bool(skipped_raw, "skipped", row_num)
                if skipped_raw is not None and skipped_raw.strip() != ""
                else False
            )
            mode_raw = (row.get("mode") or "practice").strip() or "practice"
            learner_raw = (row.get("learner_id") or "").strip() or None
            ts_raw = (row.get("timestamp") or "").strip() or None
            try:
                items.append(
                    SandboxReplayAttemptItem(
                        learner_id=learner_raw,
                        concept_id=str(row.get("concept_id") or "").strip(),
                        difficulty=cast(Difficulty, str(row.get("difficulty") or "").strip()),
                        is_correct=is_correct,
                        skipped=skipped,
                        mode=cast(AttemptMode, mode_raw),
                        timestamp=ts_raw,
                    )
                )
            except ValidationError as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Row {row_num} validation error: {exc.errors()[0]['msg']}",
                ) from exc
    except csv.Error as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Malformed CSV upload: {exc}",
        ) from exc

    if not items:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="CSV upload contains no attempt rows.",
        )

    return SandboxReplayRequest(attempts=items)


async def _read_bounded_body(request: Request, max_bytes: int) -> bytes:
    """Stream request body with a hard byte cap before JSON or multipart parsing."""
    buf = bytearray()
    async for chunk in request.stream():
        if not chunk:
            continue
        if len(buf) + len(chunk) > max_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail="Upload exceeds 1 MB size limit.",
            )
        buf.extend(chunk)
    return bytes(buf)


async def _iter_bytes(data: bytes, chunk_size: int = 65536) -> AsyncGenerator[bytes, None]:
    for idx in range(0, len(data), chunk_size):
        yield data[idx : idx + chunk_size]


@router.get("/presets", response_model=SandboxPresetsResponse)
def get_sandbox_presets() -> SandboxPresetsResponse:
    return SandboxPresetsResponse(presets=list(_load_sandbox_presets()))


@router.post("/questions", response_model=SandboxQuestionsResponse)
def get_sandbox_questions(
    payload: SandboxQuestionsRequest,
    db: DbSession,
) -> SandboxQuestionsResponse:
    course = db.scalar(select(Course).where(Course.slug == "ds"))
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Default course 'ds' is not seeded.",
        )

    concepts = list(
        db.scalars(
            select(Concept).where(
                Concept.course_id == course.id,
                Concept.slug.in_(payload.concept_slugs),
            )
        )
    )
    by_slug = {c.slug: c for c in concepts}
    concept_ids = [c.id for c in concepts]

    by_cid: dict[int, list[Question]] = defaultdict(list)
    if concept_ids:
        for q in db.scalars(
            select(Question)
            .where(Question.concept_id.in_(concept_ids))
            .order_by(Question.id.asc())
        ):
            by_cid[q.concept_id].append(q)

    selected: list[PublicQuestionSchema] = []
    for slug in payload.concept_slugs:
        concept = by_slug.get(slug)
        if concept is None:
            continue
        for q in by_cid.get(concept.id, [])[: payload.limit_per_concept]:
            selected.append(to_public_question(q, slug))

    return SandboxQuestionsResponse(questions=selected)


@router.post("/grade", response_model=SandboxGradeResponse)
def grade_sandbox_answers(
    payload: SandboxGradeRequest,
    db: DbSession,
    engine: EngineDep,
) -> SandboxGradeResponse:
    course = db.scalar(select(Course).where(Course.slug == "ds"))
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Default course 'ds' is not seeded.",
        )

    params, weak_below, mastered_at = _apply_bkt_overrides(
        course, payload.bkt_overrides, engine
    )
    _concepts, by_id, _by_slug, nodes = load_course_graph_nodes(db, course.id, engine)

    qids = [item.question_id for item in payload.answers]
    questions = {
        q.id: q
        for q in db.scalars(
            select(Question).where(
                Question.course_id == course.id,
                Question.id.in_(qids),
            )
        )
    }
    missing = [qid for qid in qids if qid not in questions]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown question_id(s): {', '.join(missing)}",
        )

    results: list[SandboxGradeResultItem] = []
    events: list[Any] = []
    for item in payload.answers:
        q = questions[item.question_id]
        concept = by_id[q.concept_id]
        is_correct = grade_question_answer(q, item.answer, skipped=item.skipped)
        results.append(
            SandboxGradeResultItem(
                question_id=q.id,
                concept_id=concept.slug,
                difficulty=cast(Difficulty, q.difficulty),
                is_correct=is_correct,
                skipped=item.skipped,
                solution_explanation=q.solution_explanation,
            )
        )
        events.append(
            engine.make_attempt_event(
                concept_id=concept.slug,
                difficulty=cast(Difficulty, q.difficulty),
                is_correct=is_correct,
                skipped=item.skipped,
                mode="practice",
            )
        )

    trace = engine.replay_attempts(
        nodes,
        events,
        params=params,
        weak_below=weak_below,
        mastered_at=mastered_at,
    )
    dag_summary = trace.get("dag_summary")
    if not isinstance(dag_summary, dict):
        dag_summary = {
            "root_gaps": trace.get("root_gaps", []),
            "downstream_gaps": trace.get("downstream_gaps", []),
        }

    return SandboxGradeResponse(
        results=results,
        trace=dict(trace),
        dag_summary=dict(dag_summary),
    )


@router.post("/replay")
async def replay_sandbox_log(
    request: Request,
    db: DbSession,
    engine: EngineDep,
) -> dict[str, object]:
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            if int(content_length) > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail="Upload exceeds 1 MB size limit.",
                )
        except ValueError:
            pass

    raw_body = await _read_bounded_body(request, MAX_UPLOAD_BYTES)
    if not raw_body:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Upload body is empty.",
        )

    content_type = (request.headers.get("content-type") or "").lower()
    if "multipart/form-data" in content_type:
        parser = MultiPartParser(
            request.headers,
            _iter_bytes(raw_body),
            max_part_size=MAX_UPLOAD_BYTES,
        )
        try:
            form = await parser.parse()
        except MultiPartException as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Malformed multipart upload: {exc}",
            ) from exc
        try:
            upload = form.get("file")
            if upload is None or not hasattr(upload, "read"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Multipart upload must include a 'file' field.",
                )
            raw_bytes = await upload.read(MAX_UPLOAD_BYTES + 1)
            if len(raw_bytes) > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail="Upload exceeds 1 MB size limit.",
                )
            replay_req = _parse_csv_replay(raw_bytes)
        finally:
            await form.close()
    else:
        try:
            raw_json = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Request body must be valid UTF-8 JSON.",
            ) from exc

        if isinstance(raw_json, dict) and isinstance(raw_json.get("attempts"), list):
            if len(raw_json["attempts"]) > MAX_REPLAY_ROWS:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Attempts exceed maximum limit of {MAX_REPLAY_ROWS} rows.",
                )
        try:
            replay_req = SandboxReplayRequest.model_validate(raw_json)
        except ValidationError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid replay payload: {exc.errors()[0]['msg']}",
            ) from exc

    course = db.scalar(select(Course).where(Course.slug == replay_req.course_slug))
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Course '{replay_req.course_slug}' not found.",
        )

    params, weak_below, mastered_at = _apply_bkt_overrides(
        course, replay_req.bkt_overrides, engine
    )
    _concepts, _by_id, by_slug, nodes = load_course_graph_nodes(db, course.id, engine)

    unknown_concepts = sorted(
        {item.concept_id for item in replay_req.attempts if item.concept_id not in by_slug}
    )
    if unknown_concepts:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown concept_id(s): {', '.join(unknown_concepts)}",
        )

    events = [
        engine.make_attempt_event(
            concept_id=item.concept_id,
            difficulty=item.difficulty,
            is_correct=item.is_correct,
            skipped=item.skipped,
            mode=item.mode,
            learner_id=item.learner_id,
            timestamp=item.timestamp,
        )
        for item in replay_req.attempts
    ]

    distinct_learners = {item.learner_id for item in replay_req.attempts if item.learner_id}
    if len(distinct_learners) > 1:
        return engine.replay_cohort(
            nodes,
            events,
            params=params,
            weak_below=weak_below,
            mastered_at=mastered_at,
        )

    return engine.replay_attempts(
        nodes,
        events,
        params=params,
        weak_below=weak_below,
        mastered_at=mastered_at,
    )


@router.post("/simulate")
def simulate_sandbox_learner(
    payload: SandboxSimulateRequest,
    db: DbSession,
    engine: EngineDep,
) -> dict[str, object]:
    course = db.scalar(select(Course).where(Course.slug == payload.course_slug))
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Course '{payload.course_slug}' not found.",
        )

    for slug, val in payload.true_mastery.items():
        if not (0.0 <= val <= 1.0):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"true_mastery['{slug}'] must be between 0.0 and 1.0.",
            )

    params, weak_below, mastered_at = _apply_bkt_overrides(
        course, payload.bkt_overrides, engine
    )
    _concepts, _by_id, by_slug, nodes = load_course_graph_nodes(db, course.id, engine)

    unknown = sorted(slug for slug in payload.true_mastery if slug not in by_slug)
    if unknown:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown concept_id(s) in true_mastery: {', '.join(unknown)}",
        )

    return engine.simulate_static_learner(
        nodes,
        payload.true_mastery,
        attempts_per_concept=payload.attempts_per_concept,
        params=params,
        weak_below=weak_below,
        mastered_at=mastered_at,
        seed=payload.seed,
    )
