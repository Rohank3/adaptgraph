"""Pure deterministic attempt replay for single learners and multi-learner cohorts."""

from __future__ import annotations

from collections import defaultdict

from app.engine.bkt import clamp_inferred_for_first_attempt, update_bkt
from app.engine.dag import (
    compute_inferred_priors,
    find_gaps,
    rank_learning_path,
    validate_acyclic,
)
from app.engine.diagnostic import initial_difficulty_from_mastery
from app.engine.difficulty import next_difficulty_state
from app.engine.persistence import evaluate_persistence
from app.engine.types import (
    DEFAULT_MASTERED_AT,
    DEFAULT_WEAK_BELOW,
    AttemptEvent,
    BKTParams,
    ConceptNode,
    ConceptState,
    Difficulty,
    MasteryStatus,
)

__all__ = [
    "AttemptEvent",
    "replay_attempts",
    "replay_cohort",
]


def _serialize_recommendation(rec: object) -> dict[str, object]:
    from app.engine.types import RankedRecommendation

    assert isinstance(rec, RankedRecommendation)
    return {
        "concept_id": rec.concept_id,
        "bucket": rec.bucket,
        "mastery_score": round(rec.mastery_score, 4),
        "status": rec.status,
        "target_difficulty": rec.target_difficulty,
        "root_gaps": list(rec.root_gaps),
        "co_ids": list(rec.co_ids),
        "rationale_facts": rec.rationale_facts,
        "rationale_text": rec.rationale_text,
    }


def replay_attempts(
    nodes: dict[str, ConceptNode],
    attempts: list[AttemptEvent],
    *,
    params: BKTParams | None = None,
    weak_below: float = DEFAULT_WEAK_BELOW,
    mastered_at: float = DEFAULT_MASTERED_AT,
) -> dict[str, object]:
    """Replay an ordered attempt log through BKT, DAG inference, difficulty, and persistence.

    Produces a step-by-step trace, final concept states, gap classification, DAG
    summary counts, and top-5 ranked recommendations without touching any database.
    """
    bkt_params = params if params is not None else BKTParams()
    topo_order = validate_acyclic(nodes)

    observed_scores: dict[str, float] = {}
    status_map: dict[str, MasteryStatus] = {cid: "unseen" for cid in topo_order}
    target_diff: dict[str, Difficulty] = {cid: "easy" for cid in topo_order}
    consec_correct: dict[str, int] = {cid: 0 for cid in topo_order}
    consec_wrong: dict[str, int] = {cid: 0 for cid in topo_order}
    raw_consec_correct: dict[str, int] = {cid: 0 for cid in topo_order}
    persistent_gap: dict[str, bool] = {cid: False for cid in topo_order}
    recent_misses: dict[str, int] = {cid: 0 for cid in topo_order}
    attempt_count: dict[str, int] = {cid: 0 for cid in topo_order}
    practice_outcomes: dict[str, list[bool]] = {cid: [] for cid in topo_order}
    total_correct: dict[str, int] = {cid: 0 for cid in topo_order}
    total_attempts: dict[str, int] = {cid: 0 for cid in topo_order}

    current_scores = compute_inferred_priors(
        nodes, observed_scores, default_p_init=bkt_params.p_init
    )
    trace: list[dict[str, object]] = []

    for step_idx, event in enumerate(attempts, start=1):
        cid = event.concept_id
        if cid not in nodes:
            raise ValueError(f"Unknown concept_id '{cid}' in attempt replay.")

        if status_map[cid] == "observed":
            bkt_before = observed_scores[cid]
        elif status_map[cid] == "inferred":
            bkt_before = clamp_inferred_for_first_attempt(current_scores[cid])
        else:
            bkt_before = bkt_params.p_init

        effective_correct = False if event.skipped else event.is_correct
        bkt_after = update_bkt(bkt_before, effective_correct, bkt_params, skipped=event.skipped)
        attempt_count[cid] += 1
        total_attempts[cid] += 1
        if effective_correct:
            total_correct[cid] += 1

        should_revisit_prereq = False
        if event.mode in ("diagnostic_quick", "diagnostic_full"):
            new_diff = initial_difficulty_from_mastery(bkt_after)
            if effective_correct:
                consec_wrong[cid] = 0
                if not event.is_repeat:
                    raw_consec_correct[cid] += 1
            else:
                consec_correct[cid] = 0
                raw_consec_correct[cid] = 0
                consec_wrong[cid] += 1
            if persistent_gap[cid]:
                persistent_gap[cid], recent_misses[cid] = evaluate_persistence(
                    practice_outcomes[cid],
                    consecutive_correct=raw_consec_correct[cid],
                    consecutive_wrong=consec_wrong[cid],
                    mastery_score=bkt_after,
                    last_mode=event.mode,
                    mastered_at=mastered_at,
                )
        else:
            new_diff, new_cc, new_cw, engine_revisit = next_difficulty_state(
                target_diff[cid],
                consec_correct[cid],
                consec_wrong[cid],
                is_correct=effective_correct,
                is_repeat=event.is_repeat,
            )
            consec_correct[cid] = new_cc
            consec_wrong[cid] = new_cw
            if effective_correct:
                if not event.is_repeat:
                    raw_consec_correct[cid] += 1
            else:
                raw_consec_correct[cid] = 0
            practice_outcomes[cid].append(effective_correct)
            persistent_gap[cid], recent_misses[cid] = evaluate_persistence(
                practice_outcomes[cid],
                consecutive_correct=raw_consec_correct[cid],
                consecutive_wrong=consec_wrong[cid],
                mastery_score=bkt_after,
                last_mode=event.mode,
                mastered_at=mastered_at,
            )
            if engine_revisit:
                should_revisit_prereq = any(
                    current_scores.get(prereq, bkt_params.p_init) < weak_below
                    for prereq in nodes[cid].prereq_ids
                )

        target_diff[cid] = new_diff
        observed_scores[cid] = bkt_after
        status_map[cid] = "observed"

        current_scores = compute_inferred_priors(
            nodes, observed_scores, default_p_init=bkt_params.p_init
        )
        for other_cid in topo_order:
            if other_cid not in observed_scores:
                status_map[other_cid] = "inferred"
                target_diff[other_cid] = initial_difficulty_from_mastery(current_scores[other_cid])

        trace.append(
            {
                "step": step_idx,
                "attempt_id": event.attempt_id,
                "learner_id": event.learner_id,
                "concept_id": cid,
                "difficulty": event.difficulty,
                "mode": event.mode,
                "is_correct": effective_correct,
                "skipped": event.skipped,
                "is_repeat": event.is_repeat,
                "timestamp": event.timestamp,
                "bkt_before": round(bkt_before, 4),
                "bkt_after": round(bkt_after, 4),
                "target_difficulty": new_diff,
                "is_persistent_gap": persistent_gap[cid],
                "recent_misses_last_5": recent_misses[cid],
                "should_revisit_prereq": should_revisit_prereq,
            }
        )

    final_states: dict[str, ConceptState] = {}
    concepts_payload: dict[str, dict[str, object]] = {}
    for cid in topo_order:
        score = observed_scores[cid] if cid in observed_scores else current_scores[cid]
        state = ConceptState(
            concept_id=cid,
            mastery_score=score,
            status=status_map[cid],
            target_difficulty=target_diff[cid],
            consecutive_correct=consec_correct[cid],
            consecutive_wrong=consec_wrong[cid],
            is_persistent_gap=persistent_gap[cid],
            recent_misses_last_5=recent_misses[cid],
            attempt_count=attempt_count[cid],
        )
        final_states[cid] = state
        concepts_payload[cid] = {
            "concept_id": cid,
            "mastery_score": round(score, 4),
            "status": state.status,
            "target_difficulty": state.target_difficulty,
            "consecutive_correct": state.consecutive_correct,
            "consecutive_wrong": state.consecutive_wrong,
            "is_persistent_gap": state.is_persistent_gap,
            "recent_misses_last_5": state.recent_misses_last_5,
            "attempt_count": state.attempt_count,
        }

    root_gaps, downstream_to_roots = find_gaps(nodes, final_states, weak_below=weak_below)
    recent_attempts_map = {
        cid: (total_correct[cid], total_attempts[cid]) for cid in topo_order
    }
    recommendations = rank_learning_path(
        nodes,
        final_states,
        weak_below=weak_below,
        mastered_at=mastered_at,
        limit=5,
        recent_attempts=recent_attempts_map,
    )

    observed_count = sum(1 for st in final_states.values() if st.status == "observed")
    inferred_count = sum(1 for st in final_states.values() if st.status == "inferred")
    unseen_count = sum(1 for st in final_states.values() if st.status == "unseen")
    mastered_count = sum(
        1
        for st in final_states.values()
        if st.status == "observed" and st.mastery_score >= mastered_at
    )
    weak_count = sum(1 for st in final_states.values() if st.mastery_score < weak_below)
    persistent_gap_count = sum(1 for st in final_states.values() if st.is_persistent_gap)
    all_mastered = bool(topo_order) and mastered_count == len(topo_order)

    downstream_list = [
        {"concept_id": cid, "root_gaps": roots}
        for cid, roots in sorted(downstream_to_roots.items())
    ]

    return {
        "attempt_count": len(attempts),
        "status": "all_mastered" if all_mastered else "active",
        "concepts": concepts_payload,
        "trace": trace,
        "root_gaps": root_gaps,
        "downstream_gaps": downstream_list,
        "dag_summary": {
            "root_gaps": root_gaps,
            "downstream_gaps": downstream_list,
            "observed_count": observed_count,
            "inferred_count": inferred_count,
            "unseen_count": unseen_count,
            "mastered_count": mastered_count,
            "weak_count": weak_count,
            "persistent_gap_count": persistent_gap_count,
        },
        "recommendations": [_serialize_recommendation(rec) for rec in recommendations],
    }


def replay_cohort(
    nodes: dict[str, ConceptNode],
    attempts: list[AttemptEvent],
    *,
    params: BKTParams | None = None,
    weak_below: float = DEFAULT_WEAK_BELOW,
    mastered_at: float = DEFAULT_MASTERED_AT,
) -> dict[str, object]:
    """Group attempts by learner_id and return per-learner traces plus aggregate metrics."""
    grouped: dict[str, list[AttemptEvent]] = defaultdict(list)
    for event in attempts:
        lid = event.learner_id if event.learner_id else "default"
        grouped[lid].append(event)

    learners_out: list[dict[str, object]] = []
    root_gap_freq: dict[str, int] = defaultdict(int)
    observed_scores_all: list[float] = []
    persistent_gap_learners = 0
    all_mastered_count = 0

    for lid in sorted(grouped.keys()):
        result = replay_attempts(
            nodes,
            grouped[lid],
            params=params,
            weak_below=weak_below,
            mastered_at=mastered_at,
        )
        learners_out.append({"learner_id": lid, **result})

        raw_roots = result.get("root_gaps")
        if isinstance(raw_roots, list):
            for root_cid in raw_roots:
                root_gap_freq[str(root_cid)] += 1

        concepts_obj = result.get("concepts")
        if isinstance(concepts_obj, dict):
            for cdata in concepts_obj.values():
                if isinstance(cdata, dict) and cdata.get("status") == "observed":
                    score_val = cdata.get("mastery_score")
                    if isinstance(score_val, (int, float)):
                        observed_scores_all.append(float(score_val))

        summary_obj = result.get("dag_summary")
        if isinstance(summary_obj, dict):
            pg_count = summary_obj.get("persistent_gap_count", 0)
            if isinstance(pg_count, int) and pg_count > 0:
                persistent_gap_learners += 1

        if result.get("status") == "all_mastered":
            all_mastered_count += 1

    sorted_root_freq = dict(
        sorted(root_gap_freq.items(), key=lambda item: (-item[1], item[0]))
    )
    mean_observed = (
        round(sum(observed_scores_all) / len(observed_scores_all), 4)
        if observed_scores_all
        else None
    )

    return {
        "learners": learners_out,
        "aggregate_summary": {
            "learner_count": len(grouped),
            "total_attempts": len(attempts),
            "root_gap_frequency": sorted_root_freq,
            "mean_observed_mastery": mean_observed,
            "persistent_gap_learners": persistent_gap_learners,
            "all_mastered_count": all_mastered_count,
        },
    }
