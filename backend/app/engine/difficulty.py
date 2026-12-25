"""Streak-based difficulty promotion, demotion, and prerequisite revisit rules."""

from __future__ import annotations

from app.engine.types import Difficulty

__all__ = [
    "PROMOTE_STREAK",
    "DEMOTE_STREAK",
    "next_difficulty_state",
]

_DIFFICULTY_ORDER: tuple[Difficulty, ...] = ("easy", "medium", "hard")
PROMOTE_STREAK: int = 3
DEMOTE_STREAK: int = 2


def _promote(current: Difficulty) -> Difficulty:
    idx = _DIFFICULTY_ORDER.index(current)
    return _DIFFICULTY_ORDER[min(idx + 1, len(_DIFFICULTY_ORDER) - 1)]


def _demote(current: Difficulty) -> Difficulty:
    idx = _DIFFICULTY_ORDER.index(current)
    return _DIFFICULTY_ORDER[max(idx - 1, 0)]


def next_difficulty_state(
    current: Difficulty,
    consecutive_correct: int,
    consecutive_wrong: int,
    *,
    is_correct: bool,
    is_repeat: bool,
) -> tuple[Difficulty, int, int, bool]:
    """Update target difficulty and streaks after a practice or reassess attempt.

    Returns (new_difficulty, new_correct_streak, new_wrong_streak, should_revisit_prereq).
    - 3 consecutive non-repeat correct answers promote difficulty and reset correct streak.
    - 2 consecutive wrong answers demote difficulty and set should_revisit_prereq=True.
    - Repeat items do not advance the promotion streak.
    - consecutive_wrong keeps incrementing on misses so persistence checks see >= 2.
    """
    if current not in _DIFFICULTY_ORDER:
        raise ValueError(f"Unsupported difficulty level: {current!r}.")

    safe_correct = max(0, consecutive_correct)
    safe_wrong = max(0, consecutive_wrong)

    if is_correct:
        if is_repeat:
            return current, safe_correct, 0, False
        new_correct = safe_correct + 1
        if new_correct >= PROMOTE_STREAK:
            return _promote(current), 0, 0, False
        return current, new_correct, 0, False

    new_wrong = safe_wrong + 1
    if new_wrong >= DEMOTE_STREAK:
        return _demote(current), 0, new_wrong, True
    return current, 0, new_wrong, False
