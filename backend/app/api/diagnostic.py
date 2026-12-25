"""Diagnostic assessment routes (Routes 6-7)."""

from __future__ import annotations

from collections import Counter, defaultdict
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import select

from app.api.deps import AuthenticatedLearner, DbSession, EngineDep, LLMDep
from app.api.engine_port import AttemptMode
from app.api.grading import grade_question_answer
from app.api.services import (
    build_learner_profile,
    compute_learnpath,
    fetch_recent_practice_outcomes,
    get_bkt_and_thresholds,
    load_course_graph_nodes,
    persist_learnpath,
    to_public_question,
)
from app.models.course import Course, Question
from app.models.learner import Attempt, MasteryState
from app.schemas.assessment import (
    DiagnosticResultItem,
    DiagnosticStartResponse,
    DiagnosticSubmitRequest,
    DiagnosticSubmitResponse,
)
from app.schemas.course import PublicQuestionSchema

router = APIRouter(prefix="/learners/{learner_id}/diagnostic", tags=["diagnostic"])


def _pick_diagnostic_question(questions: list[Question]) -> Question | None:
    if not questions:
        return None
    rank = {"easy": 0, "medium": 1, "hard": 2}
    return min(questions, key=lambda q: (rank.get(q.difficulty, 3), q.id))


@router.get("", response_model=DiagnosticStartResponse)
def get_diagnostic_questions(
    learner: AuthenticatedLearner,
    db: DbSession,
    engine: EngineDep,
    mode: Annotated[Literal["quick", "full"], Query()] = "quick",
) -> DiagnosticStartResponse:
    _concepts, _by_id, by_slug, nodes = load_course_graph_nodes(
        db, learner.course_id, engine
    )
    selected_slugs = engine.select_diagnostic_concepts(nodes, mode)

    questions = list(
        db.scalars(select(Question).where(Question.course_id == learner.course_id))
    )
    by_concept_pk: dict[int, list[Question]] = defaultdict(list)
    for q in questions:
        by_concept_pk[q.concept_id].append(q)

    selected_questions: list[PublicQuestionSchema] = []
    for slug in selected_slugs:
        concept = by_slug.get(slug)
        if concept is None:
            continue
        picked = _pick_diagnostic_question(by_concept_pk.get(concept.id, []))
        if picked is not None:
            selected_questions.append(to_public_question(picked, slug))

    return DiagnosticStartResponse(mode=mode, questions=selected_questions)


@router.post("", response_model=DiagnosticSubmitResponse)
def submit_diagnostic(
    payload: DiagnosticSubmitRequest,
    learner: AuthenticatedLearner,
    db: DbSession,
    engine: EngineDep,
    llm: LLMDep,
) -> DiagnosticSubmitResponse:
    course = db.scalar(select(Course).where(Course.id == learner.course_id))
    assert course is not None
    params, _weak_below, mastered_at = get_bkt_and_thresholds(course, engine)
    concepts, by_id, by_slug, nodes = load_course_graph_nodes(db, course.id, engine)

    question_ids = [item.question_id for item in payload.answers]
    if len(question_ids) != len(set(question_ids)):
        dups = sorted(
            qid for qid, count in Counter(question_ids).items() if count > 1
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Duplicate question_id(s) in diagnostic submission: {', '.join(dups)}",
        )

    course_questions = list(
        db.scalars(select(Question).where(Question.course_id == course.id))
    )
    by_concept_pk: dict[int, list[Question]] = defaultdict(list)
    questions_by_id: dict[str, Question] = {}
    for q in course_questions:
        by_concept_pk[q.concept_id].append(q)
        questions_by_id[q.id] = q

    missing = [qid for qid in question_ids if qid not in questions_by_id]
    if missing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unknown question_id(s) for course '{course.slug}': {', '.join(missing)}",
        )

    selected_slugs = engine.select_diagnostic_concepts(nodes, payload.mode)
    expected_question_ids: list[str] = []
    for slug in selected_slugs:
        concept_obj = by_slug.get(slug)
        if concept_obj is None:
            continue
        picked = _pick_diagnostic_question(by_concept_pk.get(concept_obj.id, []))
        if picked is not None:
            expected_question_ids.append(picked.id)

    if len(question_ids) != len(expected_question_ids):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Diagnostic mode '{payload.mode}' requires {len(expected_question_ids)} "
                f"answer(s), got {len(question_ids)}."
            ),
        )
    if set(question_ids) != set(expected_question_ids):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Submitted questions do not match the selected '{payload.mode}' "
                "diagnostic set."
            ),
        )

    questions = {qid: questions_by_id[qid] for qid in question_ids}

    states_by_cid = {
        ms.concept_id: ms
        for ms in db.scalars(
            select(MasteryState).where(MasteryState.learner_id == learner.id)
        )
    }
    prior_question_ids = set(
        db.scalars(
            select(Attempt.question_id).where(
                Attempt.learner_id == learner.id,
                Attempt.question_id.in_(question_ids),
            )
        )
    )

    attempt_mode: AttemptMode = (
        "diagnostic_quick" if payload.mode == "quick" else "diagnostic_full"
    )
    results: list[DiagnosticResultItem] = []

    for item in payload.answers:
        question = questions[item.question_id]
        concept = by_id[question.concept_id]
        is_correct = grade_question_answer(question, item.answer, skipped=item.skipped)

        ms = states_by_cid.get(concept.id)
        if ms is None:
            prior = float(params.p_init)
        elif ms.status == "inferred":
            prior = engine.clamp_inferred_for_first_attempt(ms.mastery_score)
        else:
            prior = ms.mastery_score

        bkt_after = engine.update_bkt(prior, is_correct, params, skipped=item.skipped)
        target_diff = engine.initial_difficulty_from_mastery(bkt_after)
        is_repeat_effective = question.id in prior_question_ids
        prior_question_ids.add(question.id)

        db.add(
            Attempt(
                learner_id=learner.id,
                question_id=question.id,
                concept_id=concept.id,
                mode=attempt_mode,
                submitted_answer_json={
                    "answer": item.answer,
                    "skipped": item.skipped,
                    "is_repeat": is_repeat_effective,
                },
                is_correct=is_correct,
                skipped=item.skipped,
                is_repeat=is_repeat_effective,
                difficulty=question.difficulty,
                bkt_before=prior,
                bkt_after=bkt_after,
            )
        )

        if ms is None:
            ms = MasteryState(
                learner_id=learner.id,
                concept_id=concept.id,
                mastery_score=bkt_after,
                status="observed",
                target_difficulty=target_diff,
                consecutive_correct=0,
                consecutive_wrong=0 if is_correct else 1,
                is_persistent_gap=False,
                recent_misses_last_5=0,
                attempt_count=1,
            )
            db.add(ms)
            states_by_cid[concept.id] = ms
        else:
            ms.mastery_score = bkt_after
            ms.status = "observed"
            ms.target_difficulty = target_diff
            ms.attempt_count += 1
            if is_correct:
                ms.consecutive_wrong = 0
            else:
                ms.consecutive_correct = 0
                ms.consecutive_wrong += 1
            if ms.is_persistent_gap:
                recent_outcomes = fetch_recent_practice_outcomes(
                    db, learner.id, concept.id, limit=5
                )
                reconciled_gap, recent_misses = engine.evaluate_persistence(
                    recent_outcomes,
                    consecutive_correct=ms.consecutive_correct,
                    consecutive_wrong=ms.consecutive_wrong,
                    mastery_score=bkt_after,
                    last_mode=attempt_mode,
                    mastered_at=mastered_at,
                )
                ms.is_persistent_gap = reconciled_gap
                ms.recent_misses_last_5 = recent_misses

        results.append(
            DiagnosticResultItem(
                question_id=question.id,
                concept_id=concept.slug,
                is_correct=is_correct,
                skipped=item.skipped,
                solution_explanation=question.solution_explanation,
                bkt_before=round(prior, 4),
                bkt_after=round(bkt_after, 4),
            )
        )

    # Propagate topological inferred priors for concepts that remain unassessed.
    observed_scores = {
        by_id[cid].slug: ms.mastery_score
        for cid, ms in states_by_cid.items()
        if ms.status == "observed"
    }
    inferred_map = engine.compute_inferred_priors(
        nodes, observed_scores, default_p_init=float(params.p_init)
    )
    for concept in concepts:
        if concept.slug in observed_scores:
            continue
        inferred_score = float(inferred_map.get(concept.slug, params.p_init))
        inferred_diff = engine.initial_difficulty_from_mastery(inferred_score)
        existing_ms = states_by_cid.get(concept.id)
        if existing_ms is None:
            existing_ms = MasteryState(
                learner_id=learner.id,
                concept_id=concept.id,
                mastery_score=inferred_score,
                status="inferred",
                target_difficulty=inferred_diff,
                consecutive_correct=0,
                consecutive_wrong=0,
                is_persistent_gap=False,
                recent_misses_last_5=0,
                attempt_count=0,
            )
            db.add(existing_ms)
            states_by_cid[concept.id] = existing_ms
        elif existing_ms.status != "observed":
            existing_ms.mastery_score = inferred_score
            existing_ms.status = "inferred"
            existing_ms.target_difficulty = inferred_diff

    db.flush()
    learnpath = compute_learnpath(db, learner, engine, llm)
    persist_learnpath(db, learner, learnpath)
    db.commit()
    profile = build_learner_profile(db, learner)

    return DiagnosticSubmitResponse(
        profile=profile,
        results=results,
        learnpath=learnpath,
    )
