"""Persistent-gap detection with ADR-008 auto-clear rules."""

from __future__ import annotations

from app.engine.types import DEFAULT_MASTERED_AT, AttemptMode

__all__ = [
    "PERSISTENCE_WINDOW",
    "PERSISTENCE_MISS_THRESHOLD",
    "evaluate_persistence",
]

PERSISTENCE_WINDOW: int = 5
PERSISTENCE_MISS_THRESHOLD: int = 2


def evaluate_persistence(
    recent_practice_outcomes: list[bool],
    *,
    consecutive_correct: int,
    consecutive_wrong: int,
    mastery_score: float,
    last_mode: AttemptMode,
    mastered_at: float = DEFAULT_MASTERED_AT,
) -> tuple[bool, int]:
    """Evaluate persistent-gap status and miss count in the last 5 practice outcomes.

    Flags True when >= 2 misses occur in the last 5 practice/reassess outcomes or
    consecutive_wrong >= 2. Auto-clears (False) when mastery_score >= mastered_at,
    consecutive_correct >= 3, or (last_mode == "reassess" and consecutive_correct >= 2).
    """
    window = recent_practice_outcomes[-PERSISTENCE_WINDOW:]
    recent_misses_last_5 = sum(1 for outcome in window if not outcome)

    if (
        mastery_score >= mastered_at
        or consecutive_correct >= 3
        or (last_mode == "reassess" and consecutive_correct >= 2)
    ):
        return False, recent_misses_last_5

    is_persistent_gap = recent_misses_last_5 >= PERSISTENCE_MISS_THRESHOLD or consecutive_wrong >= 2
    return is_persistent_gap, recent_misses_last_5
