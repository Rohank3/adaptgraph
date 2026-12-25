"""Typed port and runtime adapter for M3's pure-Python adaptive engine."""

from __future__ import annotations

import importlib
from dataclasses import dataclass
from typing import Any, Literal, Protocol

from fastapi import HTTPException, status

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
class BKTParamsData:
    p_init: float = 0.30
    p_transit: float = 0.10
    p_guess: float = 0.20
    p_slip: float = 0.10


@dataclass(frozen=True)
class ConceptNodeData:
    concept_id: str
    title: str
    tier: int
    co_ids: tuple[str, ...]
    prereq_ids: tuple[str, ...]


@dataclass(frozen=True)
class ConceptStateData:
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
class AttemptEventData:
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
class RankedRecommendationData:
    concept_id: str
    bucket: RecommendationBucket
    mastery_score: float
    status: MasteryStatus
    target_difficulty: Difficulty
    root_gaps: tuple[str, ...]
    co_ids: tuple[str, ...]
    rationale_facts: dict[str, object]
    rationale_text: str


class EnginePort(Protocol):
    """Protocol matching contracts/engine-interface.md."""

    def make_bkt_params(
        self,
        *,
        p_init: float = 0.30,
        p_transit: float = 0.10,
        p_guess: float = 0.20,
        p_slip: float = 0.10,
    ) -> Any: ...

    def make_concept_node(
        self,
        *,
        concept_id: str,
        title: str,
        tier: int,
        co_ids: tuple[str, ...],
        prereq_ids: tuple[str, ...],
    ) -> Any: ...

    def make_concept_state(
        self,
        *,
        concept_id: str,
        mastery_score: float,
        status: MasteryStatus,
        target_difficulty: Difficulty,
        consecutive_correct: int,
        consecutive_wrong: int,
        is_persistent_gap: bool,
        recent_misses_last_5: int,
        attempt_count: int,
    ) -> Any: ...

    def make_attempt_event(
        self,
        *,
        concept_id: str,
        difficulty: Difficulty,
        is_correct: bool,
        skipped: bool = False,
        is_repeat: bool = False,
        mode: AttemptMode = "practice",
        attempt_id: str | None = None,
        learner_id: str | None = None,
        timestamp: str | None = None,
    ) -> Any: ...

    def update_bkt(
        self, prior: float, is_correct: bool, params: Any, *, skipped: bool = False
    ) -> float: ...

    def clamp_inferred_for_first_attempt(self, score: float) -> float: ...

    def compute_inferred_priors(
        self,
        nodes: dict[str, Any],
        observed: dict[str, float],
        default_p_init: float = 0.30,
    ) -> dict[str, float]: ...

    def find_gaps(
        self,
        nodes: dict[str, Any],
        states: dict[str, Any],
        weak_below: float = 0.60,
    ) -> tuple[list[str], dict[str, list[str]]]: ...

    def rank_learning_path(
        self,
        nodes: dict[str, Any],
        states: dict[str, Any],
        *,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
        limit: int = 5,
        recent_attempts: dict[str, tuple[int, int]] | None = None,
    ) -> list[Any]: ...

    def select_diagnostic_concepts(
        self, nodes: dict[str, Any], mode: Literal["quick", "full"]
    ) -> list[str]: ...

    def initial_difficulty_from_mastery(self, mastery_score: float) -> Difficulty: ...

    def next_difficulty_state(
        self,
        current: Difficulty,
        consecutive_correct: int,
        consecutive_wrong: int,
        *,
        is_correct: bool,
        is_repeat: bool,
    ) -> tuple[Difficulty, int, int, bool]: ...

    def evaluate_persistence(
        self,
        recent_practice_outcomes: list[bool],
        *,
        consecutive_correct: int,
        consecutive_wrong: int,
        mastery_score: float,
        last_mode: AttemptMode,
        mastered_at: float = 0.80,
    ) -> tuple[bool, int]: ...

    def replay_attempts(
        self,
        nodes: dict[str, Any],
        attempts: list[Any],
        *,
        params: Any | None = None,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
    ) -> dict[str, object]: ...

    def replay_cohort(
        self,
        nodes: dict[str, Any],
        attempts: list[Any],
        *,
        params: Any | None = None,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
    ) -> dict[str, object]: ...

    def simulate_static_learner(
        self,
        nodes: dict[str, Any],
        true_mastery: dict[str, float],
        *,
        attempts_per_concept: int = 3,
        params: Any | None = None,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
        seed: int = 42,
    ) -> dict[str, object]: ...


def _load_engine_module(name: str) -> Any:
    try:
        return importlib.import_module(f"app.engine.{name}")
    except ModuleNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Adaptive engine module 'app.engine.{name}' is not yet available.",
        ) from exc


class M3EngineAdapter:
    """Runtime adapter delegating all adaptive math to app.engine.* (Lane M3)."""

    def make_bkt_params(
        self,
        *,
        p_init: float = 0.30,
        p_transit: float = 0.10,
        p_guess: float = 0.20,
        p_slip: float = 0.10,
    ) -> Any:
        mod = _load_engine_module("bkt")
        cls = getattr(mod, "BKTParams", None)
        if cls is None:
            return BKTParamsData(
                p_init=p_init, p_transit=p_transit, p_guess=p_guess, p_slip=p_slip
            )
        return cls(p_init=p_init, p_transit=p_transit, p_guess=p_guess, p_slip=p_slip)

    def make_concept_node(
        self,
        *,
        concept_id: str,
        title: str,
        tier: int,
        co_ids: tuple[str, ...],
        prereq_ids: tuple[str, ...],
    ) -> Any:
        mod = _load_engine_module("dag")
        cls = getattr(mod, "ConceptNode", None)
        if cls is None:
            return ConceptNodeData(
                concept_id=concept_id,
                title=title,
                tier=tier,
                co_ids=co_ids,
                prereq_ids=prereq_ids,
            )
        return cls(
            concept_id=concept_id,
            title=title,
            tier=tier,
            co_ids=co_ids,
            prereq_ids=prereq_ids,
        )

    def make_concept_state(
        self,
        *,
        concept_id: str,
        mastery_score: float,
        status: MasteryStatus,
        target_difficulty: Difficulty,
        consecutive_correct: int,
        consecutive_wrong: int,
        is_persistent_gap: bool,
        recent_misses_last_5: int,
        attempt_count: int,
    ) -> Any:
        mod = _load_engine_module("dag")
        cls = getattr(mod, "ConceptState", None)
        if cls is None:
            return ConceptStateData(
                concept_id=concept_id,
                mastery_score=mastery_score,
                status=status,
                target_difficulty=target_difficulty,
                consecutive_correct=consecutive_correct,
                consecutive_wrong=consecutive_wrong,
                is_persistent_gap=is_persistent_gap,
                recent_misses_last_5=recent_misses_last_5,
                attempt_count=attempt_count,
            )
        return cls(
            concept_id=concept_id,
            mastery_score=mastery_score,
            status=status,
            target_difficulty=target_difficulty,
            consecutive_correct=consecutive_correct,
            consecutive_wrong=consecutive_wrong,
            is_persistent_gap=is_persistent_gap,
            recent_misses_last_5=recent_misses_last_5,
            attempt_count=attempt_count,
        )

    def make_attempt_event(
        self,
        *,
        concept_id: str,
        difficulty: Difficulty,
        is_correct: bool,
        skipped: bool = False,
        is_repeat: bool = False,
        mode: AttemptMode = "practice",
        attempt_id: str | None = None,
        learner_id: str | None = None,
        timestamp: str | None = None,
    ) -> Any:
        mod = _load_engine_module("replay")
        cls = getattr(mod, "AttemptEvent", None)
        if cls is None:
            return AttemptEventData(
                concept_id=concept_id,
                difficulty=difficulty,
                is_correct=is_correct,
                skipped=skipped,
                is_repeat=is_repeat,
                mode=mode,
                attempt_id=attempt_id,
                learner_id=learner_id,
                timestamp=timestamp,
            )
        return cls(
            concept_id=concept_id,
            difficulty=difficulty,
            is_correct=is_correct,
            skipped=skipped,
            is_repeat=is_repeat,
            mode=mode,
            attempt_id=attempt_id,
            learner_id=learner_id,
            timestamp=timestamp,
        )

    def update_bkt(
        self, prior: float, is_correct: bool, params: Any, *, skipped: bool = False
    ) -> float:
        mod = _load_engine_module("bkt")
        return float(mod.update_bkt(prior, is_correct, params, skipped=skipped))

    def clamp_inferred_for_first_attempt(self, score: float) -> float:
        mod = _load_engine_module("bkt")
        return float(mod.clamp_inferred_for_first_attempt(score))

    def compute_inferred_priors(
        self,
        nodes: dict[str, Any],
        observed: dict[str, float],
        default_p_init: float = 0.30,
    ) -> dict[str, float]:
        mod = _load_engine_module("dag")
        result: dict[str, float] = mod.compute_inferred_priors(
            nodes, observed, default_p_init=default_p_init
        )
        return result

    def find_gaps(
        self,
        nodes: dict[str, Any],
        states: dict[str, Any],
        weak_below: float = 0.60,
    ) -> tuple[list[str], dict[str, list[str]]]:
        mod = _load_engine_module("dag")
        result: tuple[list[str], dict[str, list[str]]] = mod.find_gaps(
            nodes, states, weak_below=weak_below
        )
        return result

    def rank_learning_path(
        self,
        nodes: dict[str, Any],
        states: dict[str, Any],
        *,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
        limit: int = 5,
        recent_attempts: dict[str, tuple[int, int]] | None = None,
    ) -> list[Any]:
        mod = _load_engine_module("dag")
        result: list[Any] = mod.rank_learning_path(
            nodes,
            states,
            weak_below=weak_below,
            mastered_at=mastered_at,
            limit=limit,
            recent_attempts=recent_attempts,
        )
        return result

    def select_diagnostic_concepts(
        self, nodes: dict[str, Any], mode: Literal["quick", "full"]
    ) -> list[str]:
        mod = _load_engine_module("diagnostic")
        result: list[str] = mod.select_diagnostic_concepts(nodes, mode)
        return result

    def initial_difficulty_from_mastery(self, mastery_score: float) -> Difficulty:
        mod = _load_engine_module("diagnostic")
        result: Difficulty = mod.initial_difficulty_from_mastery(mastery_score)
        return result

    def next_difficulty_state(
        self,
        current: Difficulty,
        consecutive_correct: int,
        consecutive_wrong: int,
        *,
        is_correct: bool,
        is_repeat: bool,
    ) -> tuple[Difficulty, int, int, bool]:
        mod = _load_engine_module("difficulty")
        result: tuple[Difficulty, int, int, bool] = mod.next_difficulty_state(
            current,
            consecutive_correct,
            consecutive_wrong,
            is_correct=is_correct,
            is_repeat=is_repeat,
        )
        return result

    def evaluate_persistence(
        self,
        recent_practice_outcomes: list[bool],
        *,
        consecutive_correct: int,
        consecutive_wrong: int,
        mastery_score: float,
        last_mode: AttemptMode,
        mastered_at: float = 0.80,
    ) -> tuple[bool, int]:
        mod = _load_engine_module("persistence")
        result: tuple[bool, int] = mod.evaluate_persistence(
            recent_practice_outcomes,
            consecutive_correct=consecutive_correct,
            consecutive_wrong=consecutive_wrong,
            mastery_score=mastery_score,
            last_mode=last_mode,
            mastered_at=mastered_at,
        )
        return result

    def replay_attempts(
        self,
        nodes: dict[str, Any],
        attempts: list[Any],
        *,
        params: Any | None = None,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
    ) -> dict[str, object]:
        mod = _load_engine_module("replay")
        result: dict[str, object] = mod.replay_attempts(
            nodes, attempts, params=params, weak_below=weak_below, mastered_at=mastered_at
        )
        return result

    def replay_cohort(
        self,
        nodes: dict[str, Any],
        attempts: list[Any],
        *,
        params: Any | None = None,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
    ) -> dict[str, object]:
        mod = _load_engine_module("replay")
        result: dict[str, object] = mod.replay_cohort(
            nodes, attempts, params=params, weak_below=weak_below, mastered_at=mastered_at
        )
        return result

    def simulate_static_learner(
        self,
        nodes: dict[str, Any],
        true_mastery: dict[str, float],
        *,
        attempts_per_concept: int = 3,
        params: Any | None = None,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
        seed: int = 42,
    ) -> dict[str, object]:
        mod = _load_engine_module("simulator")
        result: dict[str, object] = mod.simulate_static_learner(
            nodes,
            true_mastery,
            attempts_per_concept=attempts_per_concept,
            params=params,
            weak_below=weak_below,
            mastered_at=mastered_at,
            seed=seed,
        )
        return result


def get_engine_port() -> EnginePort:
    """FastAPI dependency returning the M3 adaptive engine adapter."""
    return M3EngineAdapter()
