"""Static-ground-truth synthetic learner simulator for honest gap-detection evaluation."""

from __future__ import annotations

import math
import random
from collections import defaultdict

from app.engine.dag import validate_acyclic
from app.engine.replay import replay_attempts
from app.engine.types import (
    DEFAULT_MASTERED_AT,
    DEFAULT_WEAK_BELOW,
    AttemptEvent,
    AttemptMode,
    BKTParams,
    ConceptNode,
)

__all__ = [
    "simulate_static_learner",
]


def _binary_metrics(true_set: set[str], predicted_set: set[str]) -> dict[str, float]:
    if not true_set and not predicted_set:
        return {"precision": 1.0, "recall": 1.0, "f1": 1.0}
    tp = len(true_set & predicted_set)
    precision = tp / len(predicted_set) if predicted_set else 0.0
    recall = tp / len(true_set) if true_set else 0.0
    denom = precision + recall
    f1 = (2.0 * precision * recall / denom) if denom > 0.0 else 0.0
    return {
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
    }


def _compute_ancestors(nodes: dict[str, ConceptNode], topo_order: list[str]) -> dict[str, set[str]]:
    ancestors: dict[str, set[str]] = {}
    for cid in topo_order:
        anc: set[str] = set()
        for prereq in nodes[cid].prereq_ids:
            anc.add(prereq)
            anc.update(ancestors[prereq])
        ancestors[cid] = anc
    return ancestors


def _check_dag_validity(
    nodes: dict[str, ConceptNode],
    topo_order: list[str],
    pred_weak: set[str],
    pred_roots: set[str],
    recommendations: list[dict[str, object]],
) -> float:
    # Invariant 1: no predicted root gap may have a weak direct prerequisite.
    for cid in pred_roots:
        if any(prereq in pred_weak for prereq in nodes[cid].prereq_ids):
            return 0.0

    # Invariant 2: every observed downstream gap references valid predicted root gaps.
    for rec in recommendations:
        if rec.get("bucket") == "observed_downstream_gap":
            raw_roots = rec.get("root_gaps")
            if not isinstance(raw_roots, list) or not raw_roots:
                return 0.0
            if not all(str(root) in pred_roots for root in raw_roots):
                return 0.0

    # Invariant 3: within each bucket, no concept precedes any of its own ancestors.
    ancestors = _compute_ancestors(nodes, topo_order)
    by_bucket: dict[str, list[str]] = defaultdict(list)
    for rec in recommendations:
        bucket = str(rec.get("bucket", ""))
        cid = str(rec.get("concept_id", ""))
        if cid in nodes:
            by_bucket[bucket].append(cid)

    for ordered_ids in by_bucket.values():
        seen_later_checks: set[str] = set()
        for cid in reversed(ordered_ids):
            if ancestors[cid] & seen_later_checks:
                return 0.0
            seen_later_checks.add(cid)

    return 1.0


def simulate_static_learner(
    nodes: dict[str, ConceptNode],
    true_mastery: dict[str, float],
    *,
    attempts_per_concept: int = 3,
    params: BKTParams | None = None,
    weak_below: float = DEFAULT_WEAK_BELOW,
    mastered_at: float = DEFAULT_MASTERED_AT,
    seed: int = 42,
) -> dict[str, object]:
    """Simulate a learner with static true_mastery under Bernoulli guess/slip noise.

    Holds true_mastery fixed throughout the run and computes weak-concept and root-gap
    precision, recall, F1, and DAG validity rate. Never reports learning-gain deltas.
    """
    if attempts_per_concept < 1:
        raise ValueError(f"attempts_per_concept must be >= 1, got {attempts_per_concept}.")

    bkt_params = params if params is not None else BKTParams()
    topo_order = validate_acyclic(nodes)

    unknown = sorted(cid for cid in true_mastery if cid not in nodes)
    if unknown:
        raise ValueError(f"Unknown concept_id(s) in true_mastery: {', '.join(unknown)}.")

    mastery_map: dict[str, float] = {}
    for cid in topo_order:
        val = float(true_mastery.get(cid, bkt_params.p_init))
        if math.isnan(val) or math.isinf(val) or not (0.0 <= val <= 1.0):
            raise ValueError(f"true_mastery['{cid}'] must be in [0.0, 1.0], got {val!r}.")
        mastery_map[cid] = val

    rng = random.Random(seed)
    events: list[AttemptEvent] = []
    for round_idx in range(attempts_per_concept):
        mode: AttemptMode = "diagnostic_full" if round_idx == 0 else "practice"
        for cid in topo_order:
            tm = mastery_map[cid]
            p_correct = tm * (1.0 - bkt_params.p_slip) + (1.0 - tm) * bkt_params.p_guess
            p_correct = max(0.0, min(1.0, p_correct))
            is_correct = rng.random() < p_correct
            events.append(
                AttemptEvent(
                    concept_id=cid,
                    difficulty="medium",
                    is_correct=is_correct,
                    skipped=False,
                    is_repeat=False,
                    mode=mode,
                    attempt_id=f"sim_{seed}_{cid}_{round_idx + 1}",
                )
            )

    replay_result = replay_attempts(
        nodes,
        events,
        params=bkt_params,
        weak_below=weak_below,
        mastered_at=mastered_at,
    )

    true_weak = {cid for cid in topo_order if mastery_map[cid] < weak_below}
    true_roots = {
        cid
        for cid in true_weak
        if not any(prereq in true_weak for prereq in nodes[cid].prereq_ids)
    }

    concepts_obj = replay_result["concepts"]
    assert isinstance(concepts_obj, dict)
    pred_weak: set[str] = set()
    for cid, payload in concepts_obj.items():
        if isinstance(payload, dict):
            score_val = payload.get("mastery_score")
            if isinstance(score_val, (int, float)) and float(score_val) < weak_below:
                pred_weak.add(str(cid))

    raw_pred_roots = replay_result["root_gaps"]
    assert isinstance(raw_pred_roots, list)
    pred_roots = {str(cid) for cid in raw_pred_roots}

    raw_recs = replay_result["recommendations"]
    recs: list[dict[str, object]] = (
        [item for item in raw_recs if isinstance(item, dict)]
        if isinstance(raw_recs, list)
        else []
    )
    dag_validity_rate = _check_dag_validity(nodes, topo_order, pred_weak, pred_roots, recs)

    return {
        "seed": seed,
        "attempts_per_concept": attempts_per_concept,
        "weak_detection": _binary_metrics(true_weak, pred_weak),
        "root_gap_detection": _binary_metrics(true_roots, pred_roots),
        "dag_validity_rate": dag_validity_rate,
        "true_weak": sorted(true_weak),
        "predicted_weak": sorted(pred_weak),
        "true_root_gaps": sorted(true_roots),
        "predicted_root_gaps": sorted(pred_roots),
        "trace": replay_result["trace"],
        "dag_summary": replay_result["dag_summary"],
        "recommendations": recs,
    }
