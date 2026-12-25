"""Tests for Bayesian Knowledge Tracing update math and boundary clamping."""

from __future__ import annotations

import math

import pytest

from app.engine.bkt import (
    INFERRED_FIRST_ATTEMPT_MAX,
    INFERRED_FIRST_ATTEMPT_MIN,
    MAX_MASTERY,
    MIN_MASTERY,
    BKTParams,
    clamp_inferred_for_first_attempt,
    update_bkt,
)


def test_default_bkt_correct_and_wrong_math() -> None:
    params = BKTParams()
    after_correct = update_bkt(0.30, True, params)
    expected_post_c = (0.30 * 0.90) / (0.30 * 0.90 + 0.70 * 0.20)
    expected_c = expected_post_c + (1.0 - expected_post_c) * 0.10
    assert math.isclose(after_correct, expected_c, rel_tol=1e-9)

    after_wrong = update_bkt(0.30, False, params)
    expected_post_w = (0.30 * 0.10) / (0.30 * 0.10 + 0.70 * 0.80)
    expected_w = expected_post_w + (1.0 - expected_post_w) * 0.10
    assert math.isclose(after_wrong, expected_w, rel_tol=1e-9)
    assert after_wrong < 0.30 < after_correct


def test_skip_forces_wrong_with_zero_guess() -> None:
    params = BKTParams(p_init=0.30, p_transit=0.10, p_guess=0.20, p_slip=0.10)
    after_skip_true = update_bkt(0.30, True, params, skipped=True)
    after_skip_false = update_bkt(0.30, False, params, skipped=True)
    after_wrong = update_bkt(0.30, False, params, skipped=False)

    assert math.isclose(after_skip_true, after_skip_false, rel_tol=1e-12)
    expected_post = (0.30 * 0.10) / (0.30 * 0.10 + 0.70 * 1.0)
    expected_skip = expected_post + (1.0 - expected_post) * 0.10
    assert math.isclose(after_skip_true, expected_skip, rel_tol=1e-9)
    assert after_skip_true < after_wrong


def test_edge_clamping_and_monotonicity() -> None:
    params = BKTParams()
    assert update_bkt(0.0, False, params) >= MIN_MASTERY
    assert update_bkt(1.0, True, params) <= MAX_MASTERY

    priors = [0.10, 0.30, 0.50, 0.70, 0.90]
    correct_outputs = [update_bkt(p, True, params) for p in priors]
    wrong_outputs = [update_bkt(p, False, params) for p in priors]
    assert correct_outputs == sorted(correct_outputs)
    assert wrong_outputs == sorted(wrong_outputs)


def test_guess_and_slip_sensitivity() -> None:
    low_guess = BKTParams(p_guess=0.05, p_slip=0.10)
    high_guess = BKTParams(p_guess=0.40, p_slip=0.10)
    assert update_bkt(0.30, True, low_guess) > update_bkt(0.30, True, high_guess)

    low_slip = BKTParams(p_guess=0.20, p_slip=0.02)
    high_slip = BKTParams(p_guess=0.20, p_slip=0.30)
    assert update_bkt(0.70, False, low_slip) < update_bkt(0.70, False, high_slip)


def test_clamp_inferred_for_first_attempt() -> None:
    assert clamp_inferred_for_first_attempt(0.01) == INFERRED_FIRST_ATTEMPT_MIN
    assert clamp_inferred_for_first_attempt(0.45) == 0.45
    assert clamp_inferred_for_first_attempt(0.99) == INFERRED_FIRST_ATTEMPT_MAX


def test_invalid_inputs_raise_value_error() -> None:
    with pytest.raises(ValueError, match="finite float"):
        update_bkt(float("nan"), True, BKTParams())
    with pytest.raises(ValueError, match="p_guess"):
        update_bkt(0.30, True, BKTParams(p_guess=1.5))
    with pytest.raises(ValueError, match="finite float"):
        clamp_inferred_for_first_attempt(float("inf"))
