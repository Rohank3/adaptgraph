"""Tests for DAG validation, topological inferred priors, gap tracing, and ranking."""

from __future__ import annotations

import math

import pytest

from app.engine.dag import (
    compute_downstream_fanout,
    compute_inferred_priors,
    find_gaps,
    rank_learning_path,
    validate_acyclic,
)
from app.engine.types import ConceptNode, ConceptState, MasteryStatus


def _state(
    concept_id: str,
    mastery_score: float,
    status: MasteryStatus = "observed",
    is_persistent_gap: bool = False,
) -> ConceptState:
    return ConceptState(
        concept_id=concept_id,
        mastery_score=mastery_score,
        status=status,
        target_difficulty="easy" if mastery_score < 0.50 else "medium",
        consecutive_correct=0,
        consecutive_wrong=0,
        is_persistent_gap=is_persistent_gap,
        recent_misses_last_5=0,
        attempt_count=1 if status == "observed" else 0,
    )


def test_validate_acyclic_on_canonical_ds_dag(ds_nodes: dict[str, ConceptNode]) -> None:
    order = validate_acyclic(ds_nodes)
    assert len(order) == 20
    pos = {cid: idx for idx, cid in enumerate(order)}
    for cid, node in ds_nodes.items():
        for prereq in node.prereq_ids:
            assert pos[prereq] < pos[cid]


def test_validate_acyclic_rejects_cycle_self_loop_and_unknown() -> None:
    cyclic = {
        "a": ConceptNode("a", "A", 0, ("CO1",), ("b",)),
        "b": ConceptNode("b", "B", 1, ("CO1",), ("a",)),
    }
    with pytest.raises(ValueError, match="Cycle detected"):
        validate_acyclic(cyclic)

    self_loop = {"a": ConceptNode("a", "A", 0, ("CO1",), ("a",))}
    with pytest.raises(ValueError, match="Self-dependency"):
        validate_acyclic(self_loop)

    missing_prereq = {"a": ConceptNode("a", "A", 0, ("CO1",), ("ghost",))}
    with pytest.raises(ValueError, match="unknown prerequisite"):
        validate_acyclic(missing_prereq)


def test_compute_inferred_priors_propagates_unweighted_mean(
    ds_nodes: dict[str, ConceptNode],
) -> None:
    priors = compute_inferred_priors(
        ds_nodes,
        observed={"prog_basics": 0.90, "arrays_indexing": 0.40, "loops_iteration": 0.80},
        default_p_init=0.30,
    )
    assert priors["prog_basics"] == 0.90
    assert priors["recursion"] == 0.90
    assert priors["strings"] == 0.90
    # linear_search depends on arrays_indexing (0.40) and loops_iteration (0.80).
    assert math.isclose(priors["linear_search"], 0.60, rel_tol=1e-9)
    # complexity_basics depends on loops_iteration (0.80).
    assert math.isclose(priors["complexity_basics"], 0.80, rel_tol=1e-9)
    # binary_search depends on linear_search (0.60) and complexity_basics (0.80).
    assert math.isclose(priors["binary_search"], 0.70, rel_tol=1e-9)


def test_compute_inferred_priors_falls_back_when_no_observed(
    ds_nodes: dict[str, ConceptNode],
) -> None:
    priors = compute_inferred_priors(ds_nodes, {}, default_p_init=0.30)
    assert all(math.isclose(val, 0.30, rel_tol=1e-9) for val in priors.values())


def test_find_gaps_distinguishes_root_and_downstream(
    ds_nodes: dict[str, ConceptNode],
) -> None:
    states = {cid: _state(cid, 0.85, "observed") for cid in ds_nodes}
    states["arrays_indexing"] = _state("arrays_indexing", 0.30, "observed")
    states["linked_lists"] = _state("linked_lists", 0.35, "observed")
    states["stacks_queues"] = _state("stacks_queues", 0.40, "observed")
    states["recursion"] = _state("recursion", 0.25, "observed")
    states["trees_binary"] = _state("trees_binary", 0.30, "observed")

    root_gaps, downstream = find_gaps(ds_nodes, states, weak_below=0.60)
    assert root_gaps == ["arrays_indexing", "recursion"]
    assert downstream["linked_lists"] == ["arrays_indexing"]
    assert downstream["stacks_queues"] == ["arrays_indexing"]
    assert downstream["trees_binary"] == ["arrays_indexing", "recursion"]


def test_rank_learning_path_bucket_order_and_tie_breakers(
    ds_nodes: dict[str, ConceptNode],
) -> None:
    states = {cid: _state(cid, 0.85, "observed") for cid in ds_nodes}
    states["arrays_indexing"] = _state("arrays_indexing", 0.35, "observed")
    states["linked_lists"] = _state("linked_lists", 0.20, "observed")
    states["strings"] = _state("strings", 0.25, "inferred")
    states["sorting_basics"] = _state("sorting_basics", 0.65, "observed")
    states["avl_balanced_trees"] = _state("avl_balanced_trees", 0.85, "inferred")

    ranked = rank_learning_path(ds_nodes, states, limit=10)
    assert [item.concept_id for item in ranked] == [
        "arrays_indexing",
        "linked_lists",
        "strings",
        "sorting_basics",
        "avl_balanced_trees",
    ]
    assert [item.bucket for item in ranked] == [
        "observed_root_gap",
        "observed_downstream_gap",
        "inferred_weak",
        "developing",
        "developing",
    ]
    assert ranked[1].root_gaps == ("arrays_indexing",)
    assert ranked[0].rationale_text.startswith("Arrays and Indexing sits at 35% mastery.")


def test_rank_learning_path_excludes_all_observed_mastered(
    ds_nodes: dict[str, ConceptNode],
) -> None:
    states = {cid: _state(cid, 0.80, "observed") for cid in ds_nodes}
    assert rank_learning_path(ds_nodes, states) == []


def test_downstream_fanout_counts_transitive_descendants(
    ds_nodes: dict[str, ConceptNode],
) -> None:
    fanout = compute_downstream_fanout(ds_nodes)
    assert fanout["prog_basics"] == 19
    assert fanout["avl_balanced_trees"] == 0
    assert fanout["graph_traversals_bfs_dfs"] == 0
    assert fanout["arrays_indexing"] > fanout["strings"]
