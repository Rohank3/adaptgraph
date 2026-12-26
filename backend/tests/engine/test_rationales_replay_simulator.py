"""Tests for rationales, single/cohort replay, static simulator, and M2 adapter wiring."""

from __future__ import annotations

from typing import Any

import pytest

from app.api.engine_port import M3EngineAdapter
from app.engine.rationales import build_rationale_facts, render_template_rationale
from app.engine.replay import AttemptEvent, replay_attempts, replay_cohort
from app.engine.simulator import simulate_static_learner
from app.engine.types import BKTParams, ConceptNode


def test_rationale_template_cites_facts_without_em_dashes() -> None:
    facts = build_rationale_facts(
        concept_id="binary_search",
        concept_title="Binary Search",
        mastery_score=0.34,
        recent_correct=1,
        recent_total=3,
        weak_prereqs=("linear_search",),
        co_ids=("CO2",),
        is_persistent_gap=True,
        status="observed",
    )
    text = render_template_rationale(facts)
    assert "Binary Search" in text
    assert "34%" in text
    assert "1/3 attempts correct" in text
    assert "persistent gap" in text
    assert "linear_search" in text
    assert "CO2" in text
    assert "\u2014" not in text


def test_rationale_template_respects_custom_weak_below() -> None:
    facts = build_rationale_facts(
        concept_id="arrays_indexing",
        concept_title="Arrays and Indexing",
        mastery_score=0.65,
        status="observed",
    )
    assert "No direct prerequisite is weak" not in render_template_rationale(facts)
    assert "No direct prerequisite is weak" in render_template_rationale(
        facts, weak_below=0.70
    )


def test_replay_status_counts_transition_unseen_to_inferred(
    ds_nodes: dict[str, ConceptNode],
) -> None:
    empty_result = replay_attempts(ds_nodes, [])
    empty_summary = empty_result["dag_summary"]
    assert isinstance(empty_summary, dict)
    assert empty_summary["observed_count"] == 0
    assert empty_summary["inferred_count"] == 0
    assert empty_summary["unseen_count"] == len(ds_nodes)

    one_result = replay_attempts(
        ds_nodes,
        [
            AttemptEvent(
                concept_id="prog_basics",
                difficulty="easy",
                is_correct=True,
                mode="diagnostic_quick",
            )
        ],
    )
    one_summary = one_result["dag_summary"]
    assert isinstance(one_summary, dict)
    assert one_summary["observed_count"] == 1
    assert one_summary["inferred_count"] == len(ds_nodes) - 1
    assert one_summary["unseen_count"] == 0


def test_replay_single_fixture_exercises_skip_persistence_and_reassess_clear(
    ds_nodes: dict[str, ConceptNode],
    sample_single_log: dict[str, Any],
) -> None:
    events = [AttemptEvent(**item) for item in sample_single_log["attempts"]]
    result = replay_attempts(ds_nodes, events)

    assert result["attempt_count"] == 6
    assert result["status"] == "active"
    trace = result["trace"]
    assert isinstance(trace, list)
    assert len(trace) == 6

    # Step 2 is diagnostic_quick skip on arrays_indexing.
    assert trace[1]["skipped"] is True
    assert trace[1]["is_correct"] is False
    # Step 4 triggers persistent gap after 2 practice misses.
    assert trace[3]["is_persistent_gap"] is True
    assert trace[3]["recent_misses_last_5"] == 2
    # Step 6 clears persistent gap after 2 consecutive correct reassess items.
    assert trace[5]["is_persistent_gap"] is False
    assert trace[5]["mode"] == "reassess"

    # Identical inputs produce identical outputs.
    assert replay_attempts(ds_nodes, events) == result


def test_replay_cohort_groups_by_learner_and_aggregates(
    ds_nodes: dict[str, ConceptNode],
    sample_cohort_log: dict[str, Any],
) -> None:
    events = [AttemptEvent(**item) for item in sample_cohort_log["attempts"]]
    result = replay_cohort(ds_nodes, events)

    learners = result["learners"]
    assert isinstance(learners, list)
    assert [entry["learner_id"] for entry in learners] == ["sample_a", "sample_b"]
    summary = result["aggregate_summary"]
    assert isinstance(summary, dict)
    assert summary["learner_count"] == 2
    assert summary["total_attempts"] == 8
    assert isinstance(summary["root_gap_frequency"], dict)
    assert summary["mean_observed_mastery"] is not None


def test_replay_rejects_unknown_concept(ds_nodes: dict[str, ConceptNode]) -> None:
    with pytest.raises(ValueError, match="Unknown concept_id"):
        replay_attempts(
            ds_nodes,
            [AttemptEvent(concept_id="nonexistent_topic", difficulty="easy", is_correct=True)],
        )


def test_simulator_is_deterministic_static_and_preserves_dag_validity(
    ds_nodes: dict[str, ConceptNode],
    sandbox_presets: list[dict[str, Any]],
) -> None:
    by_id = {preset["id"]: preset["true_mastery"] for preset in sandbox_presets}
    run_a = simulate_static_learner(
        ds_nodes, by_id["alice"], attempts_per_concept=3, seed=42
    )
    run_b = simulate_static_learner(
        ds_nodes, by_id["alice"], attempts_per_concept=3, seed=42
    )
    assert run_a == run_b
    assert run_a["dag_validity_rate"] == 1.0
    assert "learning_gain" not in run_a
    assert "pre_post_delta" not in run_a

    for metric_key in ("weak_detection", "root_gap_detection"):
        metrics = run_a[metric_key]
        assert isinstance(metrics, dict)
        for name in ("precision", "recall", "f1"):
            assert 0.0 <= float(metrics[name]) <= 1.0

    # Zero-noise simulation with high attempts should recover exact weak and root sets.
    noiseless = simulate_static_learner(
        ds_nodes,
        {cid: (0.0 if cid in {"arrays_indexing", "linked_lists"} else 1.0) for cid in ds_nodes},
        attempts_per_concept=3,
        params=BKTParams(p_init=0.30, p_transit=0.05, p_guess=0.0, p_slip=0.0),
        seed=7,
    )
    assert noiseless["weak_detection"] == {"precision": 1.0, "recall": 1.0, "f1": 1.0}
    assert noiseless["root_gap_detection"] == {"precision": 1.0, "recall": 1.0, "f1": 1.0}
    assert noiseless["dag_validity_rate"] == 1.0


def test_m2_engine_adapter_end_to_end_compatibility(
    ds_nodes: dict[str, ConceptNode],
) -> None:
    adapter = M3EngineAdapter()
    params = adapter.make_bkt_params()
    nodes = {
        cid: adapter.make_concept_node(
            concept_id=n.concept_id,
            title=n.title,
            tier=n.tier,
            co_ids=n.co_ids,
            prereq_ids=n.prereq_ids,
        )
        for cid, n in ds_nodes.items()
    }
    assert len(adapter.select_diagnostic_concepts(nodes, "quick")) == 12
    assert adapter.update_bkt(0.30, True, params) > 0.30
    assert adapter.clamp_inferred_for_first_attempt(0.01) == 0.10
    assert adapter.initial_difficulty_from_mastery(0.85) == "hard"
    event = adapter.make_attempt_event(
        concept_id="prog_basics",
        difficulty="easy",
        is_correct=True,
        mode="diagnostic_quick",
    )
    replay = adapter.replay_attempts(nodes, [event], params=params)
    assert replay["attempt_count"] == 1
    sim = adapter.simulate_static_learner(
        nodes, {cid: 0.8 for cid in nodes}, attempts_per_concept=2, params=params, seed=1
    )
    assert sim["dag_validity_rate"] == 1.0
