"""Shared constants, type aliases, and immutable dataclasses for the adaptive engine."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

MIN_MASTERY: float = 0.01
MAX_MASTERY: float = 0.99
INFERRED_FIRST_ATTEMPT_MIN: float = 0.10
INFERRED_FIRST_ATTEMPT_MAX: float = 0.85

DEFAULT_P_INIT: float = 0.30
DEFAULT_P_TRANSIT: float = 0.10
DEFAULT_P_GUESS: float = 0.20
DEFAULT_P_SLIP: float = 0.10

DEFAULT_WEAK_BELOW: float = 0.60
DEFAULT_MASTERED_AT: float = 0.80

Difficulty = Literal["easy", "medium", "hard"]
MasteryStatus = Literal["unseen", "inferred", "observed"]
AttemptMode = Literal["diagnostic_quick", "diagnostic_full", "practice", "reassess"]
RecommendationBucket = Literal[
    "observed_root_gap",
    "observed_downstream_gap",
    "inferred_weak",
    "developing",
]


@dataclass(frozen=True)
class BKTParams:
    p_init: float = DEFAULT_P_INIT
    p_transit: float = DEFAULT_P_TRANSIT
    p_guess: float = DEFAULT_P_GUESS
    p_slip: float = DEFAULT_P_SLIP


@dataclass(frozen=True)
class ConceptNode:
    concept_id: str
    title: str
    tier: int
    co_ids: tuple[str, ...]
    prereq_ids: tuple[str, ...]


@dataclass(frozen=True)
class ConceptState:
    concept_id: str
    mastery_score: float
    status: MasteryStatus
    target_difficulty: Difficulty
    consecutive_correct: int
    consecutive_wrong: int
    is_persistent_gap: bool
    recent_misses_last_5: int
    attempt_count: int


@dataclass(frozen=True)
class AttemptEvent:
    concept_id: str
    difficulty: Difficulty
    is_correct: bool
    skipped: bool = False
    is_repeat: bool = False
    mode: AttemptMode = "practice"
    attempt_id: str | None = None
    learner_id: str | None = None
    timestamp: str | None = None


@dataclass(frozen=True)
class RankedRecommendation:
    concept_id: str
    bucket: RecommendationBucket
    mastery_score: float
    status: MasteryStatus
    target_difficulty: Difficulty
    root_gaps: tuple[str, ...]
    co_ids: tuple[str, ...]
    rationale_facts: dict[str, object]
    rationale_text: str
