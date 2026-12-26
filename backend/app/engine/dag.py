"""Prerequisite DAG validation, inferred priors, root-gap tracing, and path ranking."""

from __future__ import annotations

import heapq
from collections import defaultdict

from app.engine.rationales import build_rationale_facts, render_template_rationale
from app.engine.types import (
    DEFAULT_MASTERED_AT,
    DEFAULT_P_INIT,
    DEFAULT_WEAK_BELOW,
    ConceptNode,
    ConceptState,
    RankedRecommendation,
    RecommendationBucket,
)

__all__ = [
    "ConceptNode",
    "ConceptState",
    "RankedRecommendation",
    "RecommendationBucket",
    "compute_downstream_fanout",
    "compute_inferred_priors",
    "find_gaps",
    "rank_learning_path",
    "validate_acyclic",
]

_BUCKET_ORDER: dict[RecommendationBucket, int] = {
    "observed_root_gap": 0,
    "observed_downstream_gap": 1,
    "inferred_weak": 2,
    "developing": 3,
}


def validate_acyclic(nodes: dict[str, ConceptNode]) -> list[str]:
    """Validate prerequisite references and return deterministic topological order.

    Uses Kahn's algorithm ordered by (tier, concept_id). Raises ValueError on
    unknown prerequisites, self-dependencies, or cycles.
    """
    children: dict[str, list[str]] = defaultdict(list)
    in_degree: dict[str, int] = {}

    for cid, node in nodes.items():
        if node.concept_id != cid:
            raise ValueError(
                f"Node key '{cid}' does not match node.concept_id '{node.concept_id}'."
            )
        unique_prereqs = dict.fromkeys(node.prereq_ids)
        for prereq in unique_prereqs:
            if prereq == cid:
                raise ValueError(f"Self-dependency detected on concept '{cid}'.")
            if prereq not in nodes:
                raise ValueError(
                    f"Concept '{cid}' references unknown prerequisite '{prereq}'."
                )
            children[prereq].append(cid)
        in_degree[cid] = len(unique_prereqs)

    heap: list[tuple[int, str]] = [
        (nodes[cid].tier, cid) for cid, deg in in_degree.items() if deg == 0
    ]
    heapq.heapify(heap)

    order: list[str] = []
    while heap:
        _tier, cid = heapq.heappop(heap)
        order.append(cid)
        for child in children.get(cid, ()):
            in_degree[child] -= 1
            if in_degree[child] == 0:
                heapq.heappush(heap, (nodes[child].tier, child))

    if len(order) != len(nodes):
        cyclic = sorted(cid for cid, deg in in_degree.items() if deg > 0)
        raise ValueError(f"Cycle detected in prerequisite DAG involving: {', '.join(cyclic)}.")

    return order


def compute_downstream_fanout(nodes: dict[str, ConceptNode]) -> dict[str, int]:
    """Count unique transitive downstream descendants for each concept in the DAG."""
    topo_order = validate_acyclic(nodes)
    children: dict[str, list[str]] = defaultdict(list)
    for cid, node in nodes.items():
        for prereq in dict.fromkeys(node.prereq_ids):
            children[prereq].append(cid)

    descendants: dict[str, set[str]] = {}
    for cid in reversed(topo_order):
        reached: set[str] = set()
        for child in children.get(cid, ()):
            reached.add(child)
            reached.update(descendants[child])
        descendants[cid] = reached

    return {cid: len(descendants[cid]) for cid in topo_order}


def compute_inferred_priors(
    nodes: dict[str, ConceptNode],
    observed: dict[str, float],
    default_p_init: float = DEFAULT_P_INIT,
) -> dict[str, float]:
    """Propagate unweighted mean prerequisite priors topologically (Tier 0 to Tier 6).

    Observed concepts retain their provided scores. Each unassessed concept uses
    the mean of its direct prerequisites' current scores (observed or inferred),
    falling back to default_p_init when it has no direct prerequisites.
    """
    topo_order = validate_acyclic(nodes)
    scores: dict[str, float] = {}

    for cid in topo_order:
        if cid in observed:
            scores[cid] = float(observed[cid])
            continue
        prereq_scores = [scores[p] for p in dict.fromkeys(nodes[cid].prereq_ids) if p in scores]
        if prereq_scores:
            scores[cid] = sum(prereq_scores) / len(prereq_scores)
        else:
            scores[cid] = float(default_p_init)

    return scores


def find_gaps(
    nodes: dict[str, ConceptNode],
    states: dict[str, ConceptState],
    weak_below: float = DEFAULT_WEAK_BELOW,
) -> tuple[list[str], dict[str, list[str]]]:
    """Classify weak concepts into root gaps and downstream gaps with traced roots.

    A concept is weak when mastery_score < weak_below. A weak concept is a root gap
    when none of its direct prerequisites are weak; otherwise it is a downstream gap
    mapped to all root-gap ancestors reachable along weak prerequisites.
    """
    topo_order = validate_acyclic(nodes)
    weak_set = {
        cid
        for cid in topo_order
        if cid in states and states[cid].mastery_score < weak_below
    }

    root_gaps: list[str] = []
    downstream_to_roots: dict[str, list[str]] = {}
    ancestor_roots: dict[str, set[str]] = {}

    for cid in topo_order:
        if cid not in weak_set:
            continue
        weak_direct = [p for p in dict.fromkeys(nodes[cid].prereq_ids) if p in weak_set]
        if not weak_direct:
            root_gaps.append(cid)
            ancestor_roots[cid] = {cid}
        else:
            roots: set[str] = set()
            for prereq in weak_direct:
                roots.update(ancestor_roots[prereq])
            ancestor_roots[cid] = roots
            downstream_to_roots[cid] = sorted(roots, key=lambda r: (nodes[r].tier, r))

    root_gaps.sort(key=lambda r: (nodes[r].tier, r))
    return root_gaps, downstream_to_roots


def rank_learning_path(
    nodes: dict[str, ConceptNode],
    states: dict[str, ConceptState],
    *,
    weak_below: float = DEFAULT_WEAK_BELOW,
    mastered_at: float = DEFAULT_MASTERED_AT,
    limit: int = 5,
    recent_attempts: dict[str, tuple[int, int]] | None = None,
) -> list[RankedRecommendation]:
    """Return top-N deterministically ranked concepts for the learner's path.

    Excludes concepts with status == "observed" and mastery_score >= mastered_at.
    Orders by bucket (observed_root_gap, observed_downstream_gap, inferred_weak,
    developing), then tier asc, mastery_score asc, downstream fan-out desc, and
    concept_id asc.
    """
    if limit <= 0:
        return []

    validate_acyclic(nodes)
    fanout = compute_downstream_fanout(nodes)
    root_gaps, downstream_to_roots = find_gaps(nodes, states, weak_below=weak_below)
    root_gap_set = set(root_gaps)

    candidates: list[tuple[tuple[int, int, float, int, str], RecommendationBucket, str]] = []
    for cid, node in nodes.items():
        state = states.get(cid)
        if state is None:
            continue
        if state.status == "observed" and state.mastery_score >= mastered_at:
            continue

        bucket: RecommendationBucket
        if state.status == "observed" and state.mastery_score < weak_below:
            bucket = "observed_root_gap" if cid in root_gap_set else "observed_downstream_gap"
        elif state.mastery_score < weak_below:
            bucket = "inferred_weak"
        else:
            bucket = "developing"

        sort_key = (_BUCKET_ORDER[bucket], node.tier, state.mastery_score, -fanout[cid], cid)
        candidates.append((sort_key, bucket, cid))

    candidates.sort(key=lambda item: item[0])

    recommendations: list[RankedRecommendation] = []
    for _sort_key, bucket, cid in candidates[:limit]:
        node = nodes[cid]
        state = states[cid]
        traced_roots = tuple(downstream_to_roots.get(cid, ()))
        if recent_attempts is not None and cid in recent_attempts:
            recent_correct, recent_total = recent_attempts[cid]
        else:
            recent_correct, recent_total = 0, 0

        facts = build_rationale_facts(
            concept_id=cid,
            concept_title=node.title,
            mastery_score=state.mastery_score,
            recent_correct=recent_correct,
            recent_total=recent_total,
            weak_prereqs=traced_roots,
            co_ids=node.co_ids,
            is_persistent_gap=state.is_persistent_gap,
            status=state.status,
            bucket=bucket,
            streak_wrong=state.consecutive_wrong,
        )
        text = render_template_rationale(facts, weak_below=weak_below)
        recommendations.append(
            RankedRecommendation(
                concept_id=cid,
                bucket=bucket,
                mastery_score=state.mastery_score,
                status=state.status,
                target_difficulty=state.target_difficulty,
                root_gaps=traced_roots,
                co_ids=node.co_ids,
                rationale_facts=facts,
                rationale_text=text,
            )
        )

    return recommendations
