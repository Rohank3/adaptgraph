"""Adaptive practice and assessment routes (Routes 8-9)."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal, cast

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import AuthenticatedLearner, DbSession, EngineDep, LLMDep
from app.api.engine_port import Difficulty
from app.api.grading import grade_question_answer
from app.api.services import (
    compute_learnpath,
    fetch_recent_practice_outcomes,
    get_bkt_and_thresholds,
    persist_learnpath,
    to_public_question,
)
from app.models.course import Concept, Course, Prerequisite, Question
from app.models.learner import Attempt, MasteryState
from app.schemas.assessment import (
    AssessAnswerRequest,
    AssessAnswerResponse,
    PracticeNextResponse,
)

router = APIRouter(prefix="/learners/{learner_id}", tags=["practice"])

_DIFF_RANK: dict[str, int] = {"easy": 0, "medium": 1, "hard": 2}


def _compute_raw_consec_correct(
    db: Session,
    learner_id: str,
    concept_pk: int,
    *,
    is_correct: bool,
    is_repeat: bool,
) -> int:
    """Compute consecutive non-repeat correct streak including the current answer once."""
    if not is_correct:
        return 0

    rows = db.execute(
        select(Attempt.is_correct, Attempt.skipped, Attempt.is_repeat)
        .where(
            Attempt.learner_id == learner_id,
            Attempt.concept_id == concept_pk,
            Attempt.mode.in_(("practice", "reassess")),
        )
        .order_by(Attempt.created_at.desc(), Attempt.id.desc())
    ).all()

    streak = 0 if is_repeat else 1
    for prev_correct, prev_skipped, prev_repeat in rows:
        if prev_skipped or not prev_correct:
            break
        if not prev_repeat:
            streak += 1
    return streak


@router.get("/practice/next", response_model=PracticeNextResponse)
def get_next_practice_question(
    concept_slug: Annotated[str, Query(min_length=1)],
    learner: AuthenticatedLearner,
    db: DbSession,
    mode: Annotated[Literal["practice", "reassess"], Query()] = "practice",
) -> PracticeNextResponse:
    concept = db.scalar(
        select(Concept).where(
            Concept.course_id == learner.course_id,
            Concept.slug == concept_slug,
        )
    )
    if concept is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Concept '{concept_slug}' not found.",
        )

    questions = list(
        db.scalars(
            select(Question)
            .where(Question.concept_id == concept.id)
            .order_by(Question.id.asc())
        )
    )
    if not questions:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No questions available for concept '{concept_slug}'.",
        )

    ms = db.scalar(
        select(MasteryState).where(
            MasteryState.learner_id == learner.id,
            MasteryState.concept_id == concept.id,
        )
    )
    target_diff: Difficulty = (
        cast(Difficulty, ms.target_difficulty) if ms is not None else "easy"
    )
    desired_diff: Difficulty = "medium" if mode == "reassess" else target_diff
    desired_rank = _DIFF_RANK.get(desired_diff, 0)

    seen_last_at: dict[str, datetime] = {}
    attempts = list(
        db.scalars(
            select(Attempt)
            .where(
                Attempt.learner_id == learner.id,
                Attempt.concept_id == concept.id,
            )
            .order_by(Attempt.created_at.asc())
        )
    )
    for att in attempts:
        seen_last_at[att.question_id] = att.created_at

    unseen = [q for q in questions if q.id not in seen_last_at]
    if unseen:
        picked = min(
            unseen,
            key=lambda q: (abs(_DIFF_RANK.get(q.difficulty, 0) - desired_rank), q.id),
        )
        is_repeat = False
    else:
        picked = min(
            questions,
            key=lambda q: (
                seen_last_at[q.id],
                abs(_DIFF_RANK.get(q.difficulty, 0) - desired_rank),
                q.id,
            ),
        )
        is_repeat = True

    return PracticeNextResponse(
        question=to_public_question(picked, concept.slug),
        mode=mode,
        is_repeat=is_repeat,
        target_difficulty=target_diff,
    )


@router.post("/assess/answer", response_model=AssessAnswerResponse)
def submit_practice_answer(
    payload: AssessAnswerRequest,
    learner: AuthenticatedLearner,
    db: DbSession,
    engine: EngineDep,
    llm: LLMDep,
) -> AssessAnswerResponse:
    course = db.scalar(select(Course).where(Course.id == learner.course_id))
    assert course is not None
    params, weak_below, mastered_at = get_bkt_and_thresholds(course, engine)

    question = db.scalar(
        select(Question).where(
            Question.id == payload.question_id,
            Question.course_id == course.id,
        )
    )
    if question is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Question '{payload.question_id}' not found.",
        )

    concept = db.scalar(select(Concept).where(Concept.id == question.concept_id))
    assert concept is not None

    is_correct = grade_question_answer(question, payload.answer, skipped=False)

    ms = db.scalar(
        select(MasteryState).where(
            MasteryState.learner_id == learner.id,
            MasteryState.concept_id == concept.id,
        )
    )
    if ms is None:
        bkt_before = float(params.p_init)
        current_diff: Difficulty = "easy"
        consec_correct = 0
        consec_wrong = 0
    elif ms.status == "inferred":
        bkt_before = engine.clamp_inferred_for_first_attempt(ms.mastery_score)
        current_diff = cast(Difficulty, ms.target_difficulty)
        consec_correct = 0
        consec_wrong = 0
    else:
        bkt_before = ms.mastery_score
        current_diff = cast(Difficulty, ms.target_difficulty)
        consec_correct = ms.consecutive_correct
        consec_wrong = ms.consecutive_wrong

    bkt_after = engine.update_bkt(bkt_before, is_correct, params, skipped=False)
    is_repeat_effective = (
        db.scalar(
            select(Attempt.id)
            .where(
                Attempt.learner_id == learner.id,
                Attempt.question_id == question.id,
            )
            .limit(1)
        )
        is not None
    )
    new_diff, new_consec_c, new_consec_w, engine_revisit = engine.next_difficulty_state(
        current_diff,
        consec_correct,
        consec_wrong,
        is_correct=is_correct,
        is_repeat=is_repeat_effective,
    )
    raw_consec_correct = _compute_raw_consec_correct(
        db,
        learner.id,
        concept.id,
        is_correct=is_correct,
        is_repeat=is_repeat_effective,
    )

    db.add(
        Attempt(
            learner_id=learner.id,
            question_id=question.id,
            concept_id=concept.id,
            mode=payload.mode,
            submitted_answer_json={
                "answer": payload.answer,
                "skipped": False,
                "is_repeat": is_repeat_effective,
            },
            is_correct=is_correct,
            skipped=False,
            is_repeat=is_repeat_effective,
            difficulty=question.difficulty,
            bkt_before=bkt_before,
            bkt_after=bkt_after,
        )
    )
    db.flush()

    recent_outcomes = fetch_recent_practice_outcomes(db, learner.id, concept.id, limit=5)
    is_persistent_gap, recent_misses_last_5 = engine.evaluate_persistence(
        recent_outcomes,
        consecutive_correct=raw_consec_correct,
        consecutive_wrong=new_consec_w,
        mastery_score=bkt_after,
        last_mode=payload.mode,
        mastered_at=mastered_at,
    )

    if ms is None:
        ms = MasteryState(
            learner_id=learner.id,
            concept_id=concept.id,
            mastery_score=bkt_after,
            status="observed",
            target_difficulty=new_diff,
            consecutive_correct=new_consec_c,
            consecutive_wrong=new_consec_w,
            is_persistent_gap=is_persistent_gap,
            recent_misses_last_5=recent_misses_last_5,
            attempt_count=1,
        )
        db.add(ms)
    else:
        ms.mastery_score = bkt_after
        ms.status = "observed"
        ms.target_difficulty = new_diff
        ms.consecutive_correct = new_consec_c
        ms.consecutive_wrong = new_consec_w
        ms.is_persistent_gap = is_persistent_gap
        ms.recent_misses_last_5 = recent_misses_last_5
        ms.attempt_count += 1

    should_revisit_prereq = False
    if engine_revisit:
        prereq_ids = list(
            db.scalars(
                select(Prerequisite.prereq_id).where(
                    Prerequisite.concept_id == concept.id
                )
            )
        )
        if prereq_ids:
            prereq_states = {
                p_ms.concept_id: p_ms.mastery_score
                for p_ms in db.scalars(
                    select(MasteryState).where(
                        MasteryState.learner_id == learner.id,
                        MasteryState.concept_id.in_(prereq_ids),
                    )
                )
            }
            for pid in prereq_ids:
                score = prereq_states.get(pid, float(params.p_init))
                if score < weak_below:
                    should_revisit_prereq = True
                    break

    db.flush()
    learnpath = compute_learnpath(db, learner, engine, llm)
    persist_learnpath(db, learner, learnpath)
    db.commit()

    return AssessAnswerResponse(
        is_correct=is_correct,
        solution_explanation=question.solution_explanation,
        concept_id=concept.slug,
        bkt_before=round(bkt_before, 4),
        bkt_after=round(bkt_after, 4),
        target_difficulty=new_diff,
        is_persistent_gap=is_persistent_gap,
        should_revisit_prereq=should_revisit_prereq,
        learnpath=learnpath,
    )
