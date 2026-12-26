"""Tests for diagnostic selection, difficulty transitions, and persistence flags."""

from __future__ import annotations

import pytest

from app.engine.diagnostic import initial_difficulty_from_mastery, select_diagnostic_concepts
from app.engine.difficulty import next_difficulty_state
from app.engine.persistence import evaluate_persistence
from app.engine.types import ConceptNode


def test_select_diagnostic_full_returns_all_in_topo_order(
    ds_nodes: dict[str, ConceptNode],
) -> None:
    selected = select_diagnostic_concepts(ds_nodes, "full")
    assert len(selected) == 20
    assert len(set(selected)) == 20
    assert selected[0] == "prog_basics"


def test_select_diagnostic_quick_is_stratified_and_deterministic(
    ds_nodes: dict[str, ConceptNode],
) -> None:
    first = select_diagnostic_concepts(ds_nodes, "quick")
    second = select_diagnostic_concepts(ds_nodes, "quick")
    assert first == second
    assert len(first) == 12
    assert len(set(first)) == 12
    tiers_covered = {ds_nodes[cid].tier for cid in first}
    assert tiers_covered == {0, 1, 2, 3, 4, 5, 6}
    cos_covered = {co for cid in first for co in ds_nodes[cid].co_ids}
    assert cos_covered == {"CO1", "CO2", "CO3", "CO4", "CO5", "CO6"}


def test_select_diagnostic_rejects_invalid_mode_on_small_dag() -> None:
    small_nodes = {
        "a": ConceptNode(
            concept_id="a", title="A", tier=0, co_ids=("CO1",), prereq_ids=()
        ),
        "b": ConceptNode(
            concept_id="b", title="B", tier=1, co_ids=("CO1",), prereq_ids=("a",)
        ),
    }
    with pytest.raises(ValueError, match="Unsupported diagnostic mode"):
        select_diagnostic_concepts(small_nodes, "invalid")  # type: ignore[arg-type]


def test_initial_difficulty_thresholds() -> None:
    assert initial_difficulty_from_mastery(0.01) == "easy"
    assert initial_difficulty_from_mastery(0.4999) == "easy"
    assert initial_difficulty_from_mastery(0.50) == "medium"
    assert initial_difficulty_from_mastery(0.7999) == "medium"
    assert initial_difficulty_from_mastery(0.80) == "hard"
    assert initial_difficulty_from_mastery(0.99) == "hard"


def test_difficulty_promotes_after_three_non_repeat_correct() -> None:
    diff, cc, cw, revisit = next_difficulty_state(
        "easy", 0, 0, is_correct=True, is_repeat=False
    )
    assert (diff, cc, cw, revisit) == ("easy", 1, 0, False)

    # Repeat correct must not advance promotion streak.
    diff, cc, cw, revisit = next_difficulty_state(
        diff, cc, cw, is_correct=True, is_repeat=True
    )
    assert (diff, cc, cw, revisit) == ("easy", 1, 0, False)

    diff, cc, cw, revisit = next_difficulty_state(
        diff, cc, cw, is_correct=True, is_repeat=False
    )
    assert (diff, cc, cw, revisit) == ("easy", 2, 0, False)

    diff, cc, cw, revisit = next_difficulty_state(
        diff, cc, cw, is_correct=True, is_repeat=False
    )
    assert (diff, cc, cw, revisit) == ("medium", 0, 0, False)

    # Hard saturates at hard.
    diff, cc, cw, revisit = next_difficulty_state(
        "hard", 2, 0, is_correct=True, is_repeat=False
    )
    assert (diff, cc, cw, revisit) == ("hard", 0, 0, False)


def test_difficulty_demotes_after_two_wrong_and_requests_revisit() -> None:
    diff, cc, cw, revisit = next_difficulty_state(
        "hard", 2, 0, is_correct=False, is_repeat=False
    )
    assert (diff, cc, cw, revisit) == ("hard", 0, 1, False)

    diff, cc, cw, revisit = next_difficulty_state(
        diff, cc, cw, is_correct=False, is_repeat=False
    )
    assert (diff, cc, cw, revisit) == ("medium", 0, 2, True)

    # Easy saturates at easy and keeps incrementing consecutive_wrong.
    diff, cc, cw, revisit = next_difficulty_state(
        "easy", 0, 2, is_correct=False, is_repeat=False
    )
    assert (diff, cc, cw, revisit) == ("easy", 0, 3, True)


def test_difficulty_invalid_level_raises() -> None:
    with pytest.raises(ValueError, match="Unsupported difficulty"):
        next_difficulty_state("expert", 0, 0, is_correct=True, is_repeat=False)  # type: ignore[arg-type]


def test_persistence_window_flag_and_auto_clear_rules() -> None:
    flagged, misses = evaluate_persistence(
        [True, False, True, False, True],
        consecutive_correct=1,
        consecutive_wrong=0,
        mastery_score=0.45,
        last_mode="practice",
    )
    assert (flagged, misses) == (True, 2)

    # Older misses outside last-5 window do not flag.
    cleared_window, misses = evaluate_persistence(
        [False, False, True, True, True, True, True],
        consecutive_correct=2,
        consecutive_wrong=0,
        mastery_score=0.70,
        last_mode="practice",
    )
    assert (cleared_window, misses) == (False, 0)

    # Auto-clear at mastery >= 0.80.
    cleared_mastered, misses = evaluate_persistence(
        [False, False, True, True],
        consecutive_correct=1,
        consecutive_wrong=0,
        mastery_score=0.80,
        last_mode="practice",
    )
    assert (cleared_mastered, misses) == (False, 2)

    # Auto-clear on 3 consecutive correct.
    cleared_streak, misses = evaluate_persistence(
        [False, False, True, True, True],
        consecutive_correct=3,
        consecutive_wrong=0,
        mastery_score=0.65,
        last_mode="practice",
    )
    assert (cleared_streak, misses) == (False, 2)

    # Auto-clear on 2 consecutive reassess correct.
    cleared_reassess, misses = evaluate_persistence(
        [False, False, True, True],
        consecutive_correct=2,
        consecutive_wrong=0,
        mastery_score=0.55,
        last_mode="reassess",
    )
    assert (cleared_reassess, misses) == (False, 2)
