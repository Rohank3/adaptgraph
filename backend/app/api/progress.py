"""Learning path and learner progress analytics routes (Routes 10-11)."""

from __future__ import annotations

from collections import defaultdict
from typing import Literal, cast

from fastapi import APIRouter
from sqlalchemy import select

from app.api.deps import AuthenticatedLearner, DbSession, EngineDep, LLMDep
from app.api.services import build_and_persist_learnpath
from app.models.course import Concept, CourseOutcome
from app.models.learner import Attempt
from app.schemas.assessment import (
    COAccuracyItem,
    LearnpathResponse,
    ProgressDeltaItem,
    ProgressResponse,
    ProgressSeriesItem,
)

router = APIRouter(prefix="/learners/{learner_id}", tags=["learnpath-progress"])


@router.get("/learnpath", response_model=LearnpathResponse)
def get_learnpath(
    learner: AuthenticatedLearner,
    db: DbSession,
    engine: EngineDep,
    llm: LLMDep,
) -> LearnpathResponse:
    learnpath = build_and_persist_learnpath(db, learner, engine, llm)
    db.commit()
    return learnpath


@router.get("/progress", response_model=ProgressResponse)
def get_progress(
    learner: AuthenticatedLearner,
    db: DbSession,
) -> ProgressResponse:
    rows = db.execute(
        select(Attempt, Concept)
        .join(Concept, Attempt.concept_id == Concept.id)
        .where(Attempt.learner_id == learner.id)
        .order_by(Attempt.created_at.asc())
    ).all()

    outcomes = list(
        db.scalars(
            select(CourseOutcome)
            .where(CourseOutcome.course_id == learner.course_id)
            .order_by(CourseOutcome.code.asc())
        )
    )

    series: list[ProgressSeriesItem] = []
    per_concept: dict[str, list[float]] = defaultdict(list)
    co_correct: dict[str, int] = defaultdict(int)
    co_total: dict[str, int] = defaultdict(int)

    for attempt, concept in rows:
        series.append(
            ProgressSeriesItem(
                timestamp=attempt.created_at,
                concept_id=concept.slug,
                bkt_after=round(attempt.bkt_after, 4),
                mode=cast(
                    Literal["diagnostic_quick", "diagnostic_full", "practice", "reassess"],
                    attempt.mode,
                ),
                is_correct=attempt.is_correct,
            )
        )
        per_concept[concept.slug].append(attempt.bkt_after)
        for co_code in concept.co_ids_json:
            co_total[co_code] += 1
            if attempt.is_correct:
                co_correct[co_code] += 1

    deltas = [
        ProgressDeltaItem(
            concept_id=slug,
            pre_bkt=round(scores[0], 4),
            latest_bkt=round(scores[-1], 4),
            delta=round(scores[-1] - scores[0], 4),
            attempt_count=len(scores),
        )
        for slug, scores in sorted(per_concept.items())
    ]

    co_accuracy: list[COAccuracyItem] = []
    for outcome in outcomes:
        total = co_total.get(outcome.code, 0)
        correct = co_correct.get(outcome.code, 0)
        acc = round(correct / total, 4) if total > 0 else None
        co_accuracy.append(
            COAccuracyItem(
                code=outcome.code,
                correct_count=correct,
                total_count=total,
                accuracy=acc,
            )
        )

    return ProgressResponse(
        series=series,
        deltas=deltas,
        co_accuracy=co_accuracy,
    )
