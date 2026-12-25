"""Shared DB-to-engine assembly, profile, learnpath, and question serialization helpers."""

from __future__ import annotations

from collections import defaultdict
from functools import lru_cache
from typing import Any, Literal, cast

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.engine_port import Difficulty, EnginePort, MasteryStatus
from app.config import get_settings
from app.llm import LLMService, RationaleFacts
from app.models.course import Concept, Course, CourseOutcome, Prerequisite, Question
from app.models.learner import Attempt, Learner, MasteryState, Recommendation
from app.schemas.assessment import DownstreamGapItem, LearnpathItem, LearnpathResponse
from app.schemas.course import PublicQuestionSchema, QuestionOptionSchema
from app.schemas.learner import (
    ConceptMasterySummary,
    COReadinessItem,
    LearnerProfileResponse,
    ProfileSummary,
)


@lru_cache
def get_llm_service() -> LLMService:
    """Return the cached optional LLM phrasing service from application settings."""
    settings = get_settings()
    return LLMService(
        provider=settings.llm_provider,
        api_key=settings.llm_api_key,
        model=settings.llm_model,
        timeout_seconds=settings.llm_timeout_seconds,
    )


def get_bkt_and_thresholds(course: Course, engine: EnginePort) -> tuple[Any, float, float]:
    """Extract BKTParams and weak/mastered thresholds from course config."""
    bkt_cfg = course.config_json.get("bkt_defaults", {})
    thresh_cfg = course.config_json.get("thresholds", {})
    params = engine.make_bkt_params(
        p_init=float(bkt_cfg.get("p_init", 0.30)),
        p_transit=float(bkt_cfg.get("p_transit", 0.10)),
        p_guess=float(bkt_cfg.get("p_guess", 0.20)),
        p_slip=float(bkt_cfg.get("p_slip", 0.10)),
    )
    weak_below = float(thresh_cfg.get("weak_below", 0.60))
    mastered_at = float(thresh_cfg.get("mastered_at", 0.80))
    return params, weak_below, mastered_at


def load_course_graph_nodes(
    db: Session, course_id: int, engine: EnginePort
) -> tuple[list[Concept], dict[int, Concept], dict[str, Concept], dict[str, Any]]:
    """Load concepts and prerequisites for a course and build engine ConceptNode map."""
    concepts = list(
        db.scalars(
            select(Concept)
            .where(Concept.course_id == course_id)
            .order_by(Concept.tier.asc(), Concept.slug.asc())
        )
    )
    by_id = {c.id: c for c in concepts}
    by_slug = {c.slug: c for c in concepts}
    concept_ids = list(by_id.keys())

    prereqs_by_concept: dict[int, list[str]] = defaultdict(list)
    if concept_ids:
        edges = list(
            db.scalars(
                select(Prerequisite).where(Prerequisite.concept_id.in_(concept_ids))
            )
        )
        for edge in edges:
            prereq_concept = by_id.get(edge.prereq_id)
            if prereq_concept is not None:
                prereqs_by_concept[edge.concept_id].append(prereq_concept.slug)

    nodes: dict[str, Any] = {}
    for c in concepts:
        nodes[c.slug] = engine.make_concept_node(
            concept_id=c.slug,
            title=c.title,
            tier=c.tier,
            co_ids=tuple(c.co_ids_json),
            prereq_ids=tuple(sorted(prereqs_by_concept[c.id])),
        )
    return concepts, by_id, by_slug, nodes


def to_public_question(question: Question, concept_slug: str) -> PublicQuestionSchema:
    """Serialize a Question without answer keys or solution explanation."""
    options = (
        [QuestionOptionSchema(id=opt["id"], text=opt["text"]) for opt in question.options_json]
        if question.options_json is not None
        else None
    )
    code_lang = (
        cast(Literal["cpp17", "c11"], question.code_language)
        if question.code_language in {"cpp17", "c11"}
        else None
    )
    return PublicQuestionSchema(
        id=question.id,
        concept_id=concept_slug,
        difficulty=cast(Literal["easy", "medium", "hard"], question.difficulty),
        format=cast(
            Literal["mcq", "trace_output", "complexity", "fill_blank"], question.format
        ),
        prompt=question.prompt,
        code_snippet=question.code_snippet,
        code_language=code_lang,
        options=options,
        co_ids=list(question.co_ids_json),
        tags=list(question.tags_json),
    )


def build_learner_profile(db: Session, learner: Learner) -> LearnerProfileResponse:
    """Build the full LearnerProfileResponse including CO readiness (observed only)."""
    course = db.scalar(select(Course).where(Course.id == learner.course_id))
    assert course is not None
    thresh_cfg = course.config_json.get("thresholds", {})
    mastered_at = float(thresh_cfg.get("mastered_at", 0.80))
    bkt_cfg = course.config_json.get("bkt_defaults", {})
    default_p_init = float(bkt_cfg.get("p_init", 0.30))

    concepts = list(
        db.scalars(
            select(Concept)
            .where(Concept.course_id == course.id)
            .order_by(Concept.tier.asc(), Concept.slug.asc())
        )
    )
    outcomes = list(
        db.scalars(
            select(CourseOutcome)
            .where(CourseOutcome.course_id == course.id)
            .order_by(CourseOutcome.code.asc())
        )
    )
    states_by_cid = {
        ms.concept_id: ms
        for ms in db.scalars(
            select(MasteryState).where(MasteryState.learner_id == learner.id)
        )
    }

    concept_map: dict[str, ConceptMasterySummary] = {}
    observed_count = 0
    inferred_count = 0
    mastered_count = 0
    persistent_gap_count = 0

    co_observed_scores: dict[str, list[float]] = defaultdict(list)
    co_total_counts: dict[str, int] = defaultdict(int)

    for concept in concepts:
        for co_code in concept.co_ids_json:
            co_total_counts[co_code] += 1

        ms = states_by_cid.get(concept.id)
        if ms is None:
            summary = ConceptMasterySummary(
                mastery_score=default_p_init,
                status="unseen",
                target_difficulty="easy",
                is_persistent_gap=False,
                recent_misses_last_5=0,
                attempt_count=0,
            )
        else:
            status_val = cast(MasteryStatus, ms.status)
            summary = ConceptMasterySummary(
                mastery_score=round(ms.mastery_score, 4),
                status=status_val,
                target_difficulty=cast(Difficulty, ms.target_difficulty),
                is_persistent_gap=ms.is_persistent_gap,
                recent_misses_last_5=ms.recent_misses_last_5,
                attempt_count=ms.attempt_count,
            )
            if status_val == "observed":
                observed_count += 1
                if ms.mastery_score >= mastered_at:
                    mastered_count += 1
                for co_code in concept.co_ids_json:
                    co_observed_scores[co_code].append(ms.mastery_score)
            elif status_val == "inferred":
                inferred_count += 1
            if ms.is_persistent_gap:
                persistent_gap_count += 1

        concept_map[concept.slug] = summary

    co_readiness: list[COReadinessItem] = []
    for outcome in outcomes:
        scores = co_observed_scores.get(outcome.code, [])
        obs_mean = round(sum(scores) / len(scores), 4) if scores else None
        co_readiness.append(
            COReadinessItem(
                code=outcome.code,
                observed_mean=obs_mean,
                observed_count=len(scores),
                total_count=co_total_counts.get(outcome.code, 0),
            )
        )

    return LearnerProfileResponse(
        learner_id=learner.id,
        name=learner.name,
        course_slug=course.slug,
        concepts=concept_map,
        summary=ProfileSummary(
            observed_count=observed_count,
            inferred_count=inferred_count,
            mastered_count=mastered_count,
            persistent_gap_count=persistent_gap_count,
        ),
        co_readiness=co_readiness,
    )


def _to_rationale_facts(
    raw_facts: dict[str, object],
    concept: Concept,
    mastery_score: float,
    is_persistent_gap: bool,
    weak_prereqs: tuple[str, ...],
) -> RationaleFacts:
    def _as_int(val: object, default: int) -> int:
        if isinstance(val, int) and not isinstance(val, bool):
            return val
        if isinstance(val, float):
            return int(val)
        return default

    raw_prereqs = raw_facts.get("weak_prereqs")
    prereqs_tuple = (
        tuple(str(x) for x in raw_prereqs)
        if isinstance(raw_prereqs, (list, tuple))
        else weak_prereqs
    )
    raw_cos = raw_facts.get("co_ids")
    cos_tuple = (
        tuple(str(x) for x in raw_cos)
        if isinstance(raw_cos, (list, tuple))
        else tuple(concept.co_ids_json)
    )
    return RationaleFacts(
        concept_id=str(raw_facts.get("concept_id", concept.slug)),
        concept_title=str(raw_facts.get("concept_title", concept.title)),
        mastery_pct=_as_int(raw_facts.get("mastery_pct"), round(mastery_score * 100)),
        recent_correct=_as_int(raw_facts.get("recent_correct"), 0),
        recent_total=_as_int(raw_facts.get("recent_total"), 0),
        weak_prereqs=prereqs_tuple,
        co_ids=cos_tuple,
        is_persistent_gap=bool(raw_facts.get("is_persistent_gap", is_persistent_gap)),
    )


def compute_learnpath(
    db: Session,
    learner: Learner,
    engine: EnginePort,
    llm: LLMService,
    *,
    limit: int = 5,
) -> LearnpathResponse:
    """Compute ranked learning path via M3 engine and M1 LLM without DB writes."""
    course = db.scalar(select(Course).where(Course.id == learner.course_id))
    assert course is not None
    params, weak_below, mastered_at = get_bkt_and_thresholds(course, engine)
    concepts, _by_id, by_slug, nodes = load_course_graph_nodes(db, course.id, engine)

    states_by_cid = {
        ms.concept_id: ms
        for ms in db.scalars(
            select(MasteryState).where(MasteryState.learner_id == learner.id)
        )
    }

    engine_states: dict[str, Any] = {}
    all_mastered = bool(concepts)
    for concept in concepts:
        ms = states_by_cid.get(concept.id)
        if ms is None:
            all_mastered = False
            engine_states[concept.slug] = engine.make_concept_state(
                concept_id=concept.slug,
                mastery_score=float(params.p_init),
                status="unseen",
                target_difficulty="easy",
                consecutive_correct=0,
                consecutive_wrong=0,
                is_persistent_gap=False,
                recent_misses_last_5=0,
                attempt_count=0,
            )
        else:
            status_val = cast(MasteryStatus, ms.status)
            if status_val != "observed" or ms.mastery_score < mastered_at:
                all_mastered = False
            engine_states[concept.slug] = engine.make_concept_state(
                concept_id=concept.slug,
                mastery_score=ms.mastery_score,
                status=status_val,
                target_difficulty=cast(Difficulty, ms.target_difficulty),
                consecutive_correct=ms.consecutive_correct,
                consecutive_wrong=ms.consecutive_wrong,
                is_persistent_gap=ms.is_persistent_gap,
                recent_misses_last_5=ms.recent_misses_last_5,
                attempt_count=ms.attempt_count,
            )

    if all_mastered:
        return LearnpathResponse(
            status="all_mastered",
            root_gaps=[],
            downstream_gaps=[],
            items=[],
        )

    root_gaps, downstream_map = engine.find_gaps(nodes, engine_states, weak_below=weak_below)
    recent_attempts = _fetch_recent_attempt_counts(db, learner.id, _by_id)
    ranked = engine.rank_learning_path(
        nodes,
        engine_states,
        weak_below=weak_below,
        mastered_at=mastered_at,
        limit=limit,
        recent_attempts=recent_attempts,
    )

    items: list[LearnpathItem] = []
    for rec in ranked:
        concept = by_slug[rec.concept_id]
        state_obj = engine_states[rec.concept_id]
        facts = _to_rationale_facts(
            rec.rationale_facts,
            concept,
            rec.mastery_score,
            bool(state_obj.is_persistent_gap),
            tuple(rec.root_gaps),
        )
        phrased = llm.phrase(facts, rec.rationale_text)
        items.append(
            LearnpathItem(
                concept_id=rec.concept_id,
                bucket=rec.bucket,
                mastery_score=round(rec.mastery_score, 4),
                status=rec.status,
                target_difficulty=rec.target_difficulty,
                root_gaps=list(rec.root_gaps),
                co_ids=list(rec.co_ids),
                rationale_text=phrased.text,
                rationale_source=phrased.source,
            )
        )

    downstream_items = [
        DownstreamGapItem(concept_id=cid, root_gaps=list(roots))
        for cid, roots in sorted(downstream_map.items())
    ]
    return LearnpathResponse(
        status="active",
        root_gaps=list(root_gaps),
        downstream_gaps=downstream_items,
        items=items,
    )


def persist_learnpath(
    db: Session,
    learner: Learner,
    learnpath: LearnpathResponse,
) -> Recommendation:
    """Persist a computed LearnpathResponse snapshot in the recommendations table."""
    if learnpath.status == "all_mastered":
        rationale_text = "All concepts observed at mastered threshold."
        rationale_source: Literal["template", "llm"] = "template"
        facts_json: dict[str, Any] = {}
    elif learnpath.items:
        top = learnpath.items[0]
        rationale_text = top.rationale_text
        rationale_source = top.rationale_source
        facts_json = top.model_dump(mode="json")
    else:
        rationale_text = ""
        rationale_source = "template"
        facts_json = {}

    rec = Recommendation(
        learner_id=learner.id,
        ranked_concepts_json=learnpath.model_dump(mode="json"),
        rationale_text=rationale_text,
        rationale_source=rationale_source,
        facts_json=facts_json,
    )
    db.add(rec)
    db.flush()
    return rec


RECENT_ATTEMPT_WINDOW = 5


def _fetch_recent_attempt_counts(
    db: Session,
    learner_id: str,
    concepts_by_id: dict[int, Concept],
    *,
    window: int = RECENT_ATTEMPT_WINDOW,
) -> dict[str, tuple[int, int]]:
    """Aggregate (correct, total) over the latest non-skipped attempts per concept."""
    ranked_subq = (
        select(
            Attempt.concept_id.label("concept_id"),
            Attempt.is_correct.label("is_correct"),
            func.row_number()
            .over(
                partition_by=Attempt.concept_id,
                order_by=(Attempt.created_at.desc(), Attempt.id.desc()),
            )
            .label("rn"),
        )
        .where(
            Attempt.learner_id == learner_id,
            Attempt.skipped.is_(False),
        )
        .subquery()
    )
    rows = db.execute(
        select(ranked_subq.c.concept_id, ranked_subq.c.is_correct).where(
            ranked_subq.c.rn <= window
        )
    ).all()

    counts: dict[str, list[int]] = {}
    for concept_pk, is_correct in rows:
        if not isinstance(concept_pk, int):
            continue
        concept = concepts_by_id.get(concept_pk)
        if concept is None:
            continue
        pair = counts.setdefault(concept.slug, [0, 0])
        pair[1] += 1
        if is_correct:
            pair[0] += 1
    return {slug: (pair[0], pair[1]) for slug, pair in counts.items()}


def fetch_recent_practice_outcomes(
    db: Session, learner_id: str, concept_pk: int, limit: int = 5
) -> list[bool]:
    """Return the most recent practice/reassess correctness flags (oldest-to-newest)."""
    rows = list(
        db.scalars(
            select(Attempt.is_correct)
            .where(
                Attempt.learner_id == learner_id,
                Attempt.concept_id == concept_pk,
                Attempt.mode.in_(("practice", "reassess")),
            )
            .order_by(Attempt.created_at.desc())
            .limit(limit)
        )
    )
    rows.reverse()
    return rows
