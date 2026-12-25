"""Bayesian Knowledge Tracing (BKT) update rules using standard library math only."""

from __future__ import annotations

import math

from app.engine.types import (
    DEFAULT_P_GUESS,
    DEFAULT_P_INIT,
    DEFAULT_P_SLIP,
    DEFAULT_P_TRANSIT,
    INFERRED_FIRST_ATTEMPT_MAX,
    INFERRED_FIRST_ATTEMPT_MIN,
    MAX_MASTERY,
    MIN_MASTERY,
    BKTParams,
)

__all__ = [
    "BKTParams",
    "DEFAULT_P_GUESS",
    "DEFAULT_P_INIT",
    "DEFAULT_P_SLIP",
    "DEFAULT_P_TRANSIT",
    "INFERRED_FIRST_ATTEMPT_MAX",
    "INFERRED_FIRST_ATTEMPT_MIN",
    "MAX_MASTERY",
    "MIN_MASTERY",
    "clamp",
    "clamp_inferred_for_first_attempt",
    "update_bkt",
]


def clamp(value: float, low: float, high: float) -> float:
    """Clamp a finite float into the closed interval [low, high]."""
    if math.isnan(value) or math.isinf(value):
        raise ValueError(f"Expected a finite float, got {value!r}.")
    if value < low:
        return low
    if value > high:
        return high
    return value


def _validate_params(params: BKTParams) -> None:
    for name, val, low, high in (
        ("p_init", params.p_init, 0.0, 1.0),
        ("p_transit", params.p_transit, 0.0, 1.0),
        ("p_guess", params.p_guess, 0.0, 1.0),
        ("p_slip", params.p_slip, 0.0, 1.0),
    ):
        if math.isnan(val) or math.isinf(val) or not (low <= val <= high):
            raise ValueError(f"{name} must be a finite float in [{low}, {high}], got {val!r}.")


def update_bkt(
    prior: float,
    is_correct: bool,
    params: BKTParams,
    *,
    skipped: bool = False,
) -> float:
    """Apply one Corbett & Anderson BKT posterior + transition step.

    When skipped=True, forces is_correct=False and p_guess=0.0 so "I don't know"
    responses record low mastery signal without random-guess attenuation.
    """
    _validate_params(params)
    p = clamp(prior, MIN_MASTERY, MAX_MASTERY)

    observed_correct = False if skipped else is_correct
    p_guess = 0.0 if skipped else params.p_guess
    p_slip = params.p_slip

    if observed_correct:
        numerator = p * (1.0 - p_slip)
        denominator = numerator + (1.0 - p) * p_guess
    else:
        numerator = p * p_slip
        denominator = numerator + (1.0 - p) * (1.0 - p_guess)

    posterior = numerator / denominator if denominator > 0.0 else p
    updated = posterior + (1.0 - posterior) * params.p_transit
    return clamp(updated, MIN_MASTERY, MAX_MASTERY)


def clamp_inferred_for_first_attempt(score: float) -> float:
    """Clamp an inferred prior to [0.10, 0.85] before the first direct attempt."""
    return clamp(score, INFERRED_FIRST_ATTEMPT_MIN, INFERRED_FIRST_ATTEMPT_MAX)
