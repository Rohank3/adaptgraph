"""Stratified diagnostic concept selection and initial difficulty mapping."""

from __future__ import annotations

from collections import defaultdict
from typing import Literal

from app.engine.dag import compute_downstream_fanout, validate_acyclic
from app.engine.types import ConceptNode, Difficulty

__all__ = [
    "QUICK_DIAGNOSTIC_SIZE",
    "initial_difficulty_from_mastery",
    "select_diagnostic_concepts",
]

QUICK_DIAGNOSTIC_SIZE: int = 12


def select_diagnostic_concepts(
    nodes: dict[str, ConceptNode],
    mode: Literal["quick", "full"],
) -> list[str]:
    """Select diagnostic concepts in deterministic topological order.

    In "full" mode, returns every concept in topological order.
    In "quick" mode, returns up to 12 stratified concepts spanning all tiers
    and maximizing branch/course-outcome coverage across the DAG.
    """
    topo_order = validate_acyclic(nodes)
    if mode not in ("quick", "full"):
        raise ValueError(f"Unsupported diagnostic mode: {mode!r}.")
    if mode == "full" or len(topo_order) <= QUICK_DIAGNOSTIC_SIZE:
        return topo_order

    fanout = compute_downstream_fanout(nodes)
    by_tier: dict[int, list[str]] = defaultdict(list)
    for cid in topo_order:
        by_tier[nodes[cid].tier].append(cid)

    tiers = sorted(by_tier.keys())
    selected: list[str] = []
    selected_set: set[str] = set()
    covered_cos: set[str] = set()

    def _pick_best(candidates: list[str]) -> str:
        return min(
            candidates,
            key=lambda cid: (
                -len(set(nodes[cid].co_ids) - covered_cos),
                -fanout[cid],
                -len(nodes[cid].prereq_ids),
                cid,
            ),
        )

    # Pass 1: guarantee at least one concept per tier present in the DAG.
    for tier in tiers:
        if len(selected) >= QUICK_DIAGNOSTIC_SIZE:
            break
        choice = _pick_best(by_tier[tier])
        selected.append(choice)
        selected_set.add(choice)
        covered_cos.update(nodes[choice].co_ids)

    # Pass 2: fill remaining slots round-robin across tiers with unselected nodes,
    # favoring tiers with the largest remaining pools and uncovered outcomes/branches.
    while len(selected) < QUICK_DIAGNOSTIC_SIZE:
        remaining_tiers = [
            tier
            for tier in tiers
            if any(cid not in selected_set for cid in by_tier[tier])
        ]
        if not remaining_tiers:
            break
        remaining_tiers.sort(
            key=lambda t: (
                -sum(1 for cid in by_tier[t] if cid not in selected_set),
                t,
            )
        )
        progressed = False
        for tier in remaining_tiers:
            if len(selected) >= QUICK_DIAGNOSTIC_SIZE:
                break
            pool = [cid for cid in by_tier[tier] if cid not in selected_set]
            if not pool:
                continue
            choice = _pick_best(pool)
            selected.append(choice)
            selected_set.add(choice)
            covered_cos.update(nodes[choice].co_ids)
            progressed = True
        if not progressed:
            break

    return [cid for cid in topo_order if cid in selected_set]


def initial_difficulty_from_mastery(mastery_score: float) -> Difficulty:
    """Map mastery probability to starting difficulty tier.

    < 0.50 -> "easy", [0.50, 0.80) -> "medium", >= 0.80 -> "hard".
    """
    if mastery_score < 0.50:
        return "easy"
    if mastery_score < 0.80:
        return "medium"
    return "hard"
