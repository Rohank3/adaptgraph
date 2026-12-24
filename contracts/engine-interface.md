# Adaptive Engine Interface Contract (`backend/app/engine/`)

Lane M3 implements these pure-Python modules using Python standard library imports only. Lane M2 calls them from FastAPI services; Lane M6 imports `replay.py` and `simulator.py` for benchmarking.

Any signature change requires a dedicated `contract:` PR reviewed by M1.

## Constants

- `MIN_MASTERY = 0.01`, `MAX_MASTERY = 0.99`
- `INFERRED_FIRST_ATTEMPT_MIN = 0.10`, `INFERRED_FIRST_ATTEMPT_MAX = 0.85`
- Default `BKTParams`: `p_init=0.30`, `p_transit=0.10`, `p_guess=0.20`, `p_slip=0.10`
- Default thresholds: `weak_below=0.60`, `mastered_at=0.80`

## Dataclasses

```python
from dataclasses import dataclass
from typing import Literal

Difficulty = Literal["easy", "medium", "hard"]
MasteryStatus = Literal["unseen", "inferred", "observed"]
AttemptMode = Literal["diagnostic_quick", "diagnostic_full", "practice", "reassess"]

@dataclass(frozen=True)
class BKTParams:
    p_init: float = 0.30
    p_transit: float = 0.10
    p_guess: float = 0.20
    p_slip: float = 0.10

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
    bucket: Literal["observed_root_gap", "observed_downstream_gap", "inferred_weak", "developing"]
    mastery_score: float
    status: MasteryStatus
    target_difficulty: Difficulty
    root_gaps: tuple[str, ...]
    co_ids: tuple[str, ...]
    rationale_facts: dict[str, object]
    rationale_text: str
```

## Module Signatures

### `bkt.py`
- `update_bkt(prior: float, is_correct: bool, params: BKTParams, *, skipped: bool = False) -> float`
  - When `skipped=True`, force `is_correct=False` and `p_guess=0.0`.
  - Apply posterior update then transition step, clamped to `[0.01, 0.99]`.
- `clamp_inferred_for_first_attempt(score: float) -> float`
  - Clamp to `[0.10, 0.85]`.

### `dag.py`
- `validate_acyclic(nodes: dict[str, ConceptNode]) -> list[str]`
  - Return topological order (Kahn's algorithm); raise `ValueError` on cycle or unknown prerequisite.
- `compute_inferred_priors(nodes: dict[str, ConceptNode], observed: dict[str, float], default_p_init: float = 0.30) -> dict[str, float]`
  - Walk topological order (Tier 0 to Tier 6). For each concept not in `observed`, compute the unweighted mean of its direct prerequisites' current scores (observed or already inferred); fall back to `default_p_init` when it has no direct prerequisites or none have scores.
- `find_gaps(nodes: dict[str, ConceptNode], states: dict[str, ConceptState], weak_below: float = 0.60) -> tuple[list[str], dict[str, list[str]]]`
  - Returns `(root_gaps, downstream_to_roots)`. A root gap has `mastery_score < weak_below` and zero weak direct prerequisites.
- `rank_learning_path(nodes: dict[str, ConceptNode], states: dict[str, ConceptState], *, weak_below: float = 0.60, mastered_at: float = 0.80, limit: int = 5) -> list[RankedRecommendation]`
  - Exclude concepts with `status == "observed"` and `mastery_score >= mastered_at`.
  - Order by bucket (`observed_root_gap`, `observed_downstream_gap`, `inferred_weak`, `developing`), then `tier` asc, `mastery_score` asc, downstream fan-out count desc, `concept_id` asc.

### `diagnostic.py`
- `select_diagnostic_concepts(nodes: dict[str, ConceptNode], mode: Literal["quick", "full"]) -> list[str]`
  - `"full"` returns all concepts in topological order.
  - `"quick"` returns 12 stratified concepts spanning Tiers 0 to 6 across all branches (deterministic selection).
- `initial_difficulty_from_mastery(mastery_score: float) -> Difficulty`
  - `< 0.50` -> `"easy"`, `0.50..0.7999` -> `"medium"`, `>= 0.80` -> `"hard"`.

### `difficulty.py`
- `next_difficulty_state(current: Difficulty, consecutive_correct: int, consecutive_wrong: int, *, is_correct: bool, is_repeat: bool) -> tuple[Difficulty, int, int, bool]`
  - Returns `(new_difficulty, new_correct_streak, new_wrong_streak, should_revisit_prereq)`.
  - 3 consecutive non-repeat correct answers promote difficulty and reset correct streak.
  - 2 consecutive wrong answers demote difficulty and set `should_revisit_prereq=True`.
  - Repeat items do not advance the promotion streak.

### `persistence.py`
- `evaluate_persistence(recent_practice_outcomes: list[bool], *, consecutive_correct: int, consecutive_wrong: int, mastery_score: float, last_mode: AttemptMode, mastered_at: float = 0.80) -> tuple[bool, int]`
  - Returns `(is_persistent_gap, recent_misses_last_5)`.
  - Flag `True` when `>= 2` misses appear in the last 5 `practice`/`reassess` outcomes or `consecutive_wrong >= 2`.
  - Auto-clear (`False`) when `mastery_score >= mastered_at`, or `consecutive_correct >= 3`, or (`last_mode == "reassess"` and `consecutive_correct >= 2`).

### `rationales.py`
- `build_rationale_facts(...) -> dict[str, object]`
- `render_template_rationale(facts: dict[str, object]) -> str`
  - Plain active-voice explanation citing concept title, mastery percentage, recent accuracy counts, weak prerequisites (if any), and CO codes.

### `replay.py`
- `replay_attempts(nodes: dict[str, ConceptNode], attempts: list[AttemptEvent], *, params: BKTParams | None = None, weak_below: float = 0.60, mastered_at: float = 0.80) -> dict[str, object]`
- `replay_cohort(nodes: dict[str, ConceptNode], attempts: list[AttemptEvent], *, params: BKTParams | None = None, weak_below: float = 0.60, mastered_at: float = 0.80) -> dict[str, object]`
  - Groups by `learner_id` when multiple IDs exist and returns per-learner traces plus aggregate cohort counts.

### `simulator.py`
- `simulate_static_learner(nodes: dict[str, ConceptNode], true_mastery: dict[str, float], *, attempts_per_concept: int = 3, params: BKTParams | None = None, weak_below: float = 0.60, mastered_at: float = 0.80, seed: int = 42) -> dict[str, object]`
  - Holds `true_mastery` static. Generates Bernoulli responses with guess/slip noise, runs `replay_attempts`, and computes precision, recall, and F1 for both all weak concepts (`< weak_below`) and root weak concepts. Never reports simulated learning-gain deltas.
