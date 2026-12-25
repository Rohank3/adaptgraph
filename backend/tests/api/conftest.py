"""Shared fixtures and contract-compliant EnginePort test double for API tests."""

from __future__ import annotations

import json
import shutil
from collections.abc import Generator
from pathlib import Path
from typing import Any, Literal

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.api.engine_port import (
    AttemptEventData,
    AttemptMode,
    BKTParamsData,
    ConceptNodeData,
    ConceptStateData,
    Difficulty,
    MasteryStatus,
    RankedRecommendationData,
    get_engine_port,
)
from app.api.router import api_router
from app.db.base import Base
from app.db.seed import load_course_pack
from app.db.session import get_db

REPO_ROOT = Path(__file__).resolve().parents[3]
DS_PACK_DIR = REPO_ROOT / "data" / "courses" / "ds"


class StubEngine:
    """Contract-compliant EnginePort test double for isolated API & DB tests."""

    def make_bkt_params(
        self,
        *,
        p_init: float = 0.30,
        p_transit: float = 0.10,
        p_guess: float = 0.20,
        p_slip: float = 0.10,
    ) -> BKTParamsData:
        return BKTParamsData(
            p_init=p_init, p_transit=p_transit, p_guess=p_guess, p_slip=p_slip
        )

    def make_concept_node(
        self,
        *,
        concept_id: str,
        title: str,
        tier: int,
        co_ids: tuple[str, ...],
        prereq_ids: tuple[str, ...],
    ) -> ConceptNodeData:
        return ConceptNodeData(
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
    ) -> ConceptStateData:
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
    ) -> AttemptEventData:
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

    def update_bkt(
        self,
        prior: float,
        is_correct: bool,
        params: BKTParamsData,
        *,
        skipped: bool = False,
    ) -> float:
        effective_correct = False if skipped else is_correct
        p_guess = 0.0 if skipped else params.p_guess
        if effective_correct:
            num = prior * (1.0 - params.p_slip)
            den = num + (1.0 - prior) * p_guess
        else:
            num = prior * params.p_slip
            den = num + (1.0 - prior) * (1.0 - p_guess)
        posterior = num / den if den > 0 else prior
        updated = posterior + (1.0 - posterior) * params.p_transit
        return max(0.01, min(0.99, updated))

    def clamp_inferred_for_first_attempt(self, score: float) -> float:
        return max(0.10, min(0.85, score))

    def compute_inferred_priors(
        self,
        nodes: dict[str, ConceptNodeData],
        observed: dict[str, float],
        default_p_init: float = 0.30,
    ) -> dict[str, float]:
        scores: dict[str, float] = dict(observed)
        for cid in sorted(nodes, key=lambda k: (nodes[k].tier, k)):
            if cid in scores:
                continue
            prereq_vals = [scores[p] for p in nodes[cid].prereq_ids if p in scores]
            scores[cid] = (
                sum(prereq_vals) / len(prereq_vals) if prereq_vals else default_p_init
            )
        return scores

    def find_gaps(
        self,
        nodes: dict[str, ConceptNodeData],
        states: dict[str, ConceptStateData],
        weak_below: float = 0.60,
    ) -> tuple[list[str], dict[str, list[str]]]:
        weak = {cid for cid, st in states.items() if st.mastery_score < weak_below}
        root_gaps = sorted(
            cid
            for cid in weak
            if not any(p in weak for p in nodes[cid].prereq_ids)
        )
        downstream: dict[str, list[str]] = {}
        for cid in sorted(weak):
            if cid in root_gaps:
                continue
            roots = [p for p in nodes[cid].prereq_ids if p in root_gaps]
            downstream[cid] = roots or [p for p in nodes[cid].prereq_ids if p in weak]
        return root_gaps, downstream

    def rank_learning_path(
        self,
        nodes: dict[str, ConceptNodeData],
        states: dict[str, ConceptStateData],
        *,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
        limit: int = 5,
        recent_attempts: dict[str, tuple[int, int]] | None = None,
    ) -> list[RankedRecommendationData]:
        root_gaps, downstream = self.find_gaps(nodes, states, weak_below=weak_below)
        root_set = set(root_gaps)
        recs: list[RankedRecommendationData] = []
        for cid, st in sorted(states.items(), key=lambda kv: (nodes[kv[0]].tier, kv[0])):
            if st.status == "observed" and st.mastery_score >= mastered_at:
                continue
            if st.mastery_score < weak_below:
                if cid in root_set:
                    bucket: Literal[
                        "observed_root_gap",
                        "observed_downstream_gap",
                        "inferred_weak",
                        "developing",
                    ] = "observed_root_gap"
                elif st.status == "observed":
                    bucket = "observed_downstream_gap"
                else:
                    bucket = "inferred_weak"
            else:
                bucket = "developing"
            pct = round(st.mastery_score * 100)
            recent_correct, recent_total = (
                recent_attempts.get(cid, (0, st.attempt_count))
                if recent_attempts is not None
                else (0, st.attempt_count)
            )
            recs.append(
                RankedRecommendationData(
                    concept_id=cid,
                    bucket=bucket,
                    mastery_score=st.mastery_score,
                    status=st.status,
                    target_difficulty=st.target_difficulty,
                    root_gaps=tuple(downstream.get(cid, [])),
                    co_ids=nodes[cid].co_ids,
                    rationale_facts={
                        "concept_id": cid,
                        "concept_title": nodes[cid].title,
                        "mastery_pct": pct,
                        "recent_correct": recent_correct,
                        "recent_total": recent_total,
                        "weak_prereqs": list(downstream.get(cid, [])),
                        "co_ids": list(nodes[cid].co_ids),
                        "is_persistent_gap": st.is_persistent_gap,
                    },
                    rationale_text=f"{nodes[cid].title} sits at {pct}% mastery.",
                )
            )
            if len(recs) >= limit:
                break
        return recs

    def select_diagnostic_concepts(
        self, nodes: dict[str, ConceptNodeData], mode: Literal["quick", "full"]
    ) -> list[str]:
        ordered = [
            cid for cid in sorted(nodes, key=lambda k: (nodes[k].tier, k))
        ]
        if mode == "full":
            return ordered
        return ordered[:12]

    def initial_difficulty_from_mastery(self, mastery_score: float) -> Difficulty:
        if mastery_score < 0.50:
            return "easy"
        if mastery_score < 0.80:
            return "medium"
        return "hard"

    def next_difficulty_state(
        self,
        current: Difficulty,
        consecutive_correct: int,
        consecutive_wrong: int,
        *,
        is_correct: bool,
        is_repeat: bool,
    ) -> tuple[Difficulty, int, int, bool]:
        if is_correct:
            new_c = consecutive_correct if is_repeat else consecutive_correct + 1
            new_w = 0
            new_d = current
            if new_c >= 3:
                new_d = "medium" if current == "easy" else "hard"
                new_c = 0
            return new_d, new_c, new_w, False
        new_w = consecutive_wrong + 1
        new_c = 0
        revisit = new_w >= 2
        new_d = current
        if new_w >= 2:
            new_d = "medium" if current == "hard" else "easy"
        return new_d, new_c, new_w, revisit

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
        misses = sum(1 for ok in recent_practice_outcomes[-5:] if not ok)
        if mastery_score >= mastered_at or consecutive_correct >= 3:
            return False, misses
        if last_mode == "reassess" and consecutive_correct >= 2:
            return False, misses
        return (misses >= 2 or consecutive_wrong >= 2), misses

    def replay_attempts(
        self,
        nodes: dict[str, ConceptNodeData],
        attempts: list[AttemptEventData],
        *,
        params: BKTParamsData | None = None,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
    ) -> dict[str, object]:
        return {
            "attempt_count": len(attempts),
            "root_gaps": [],
            "downstream_gaps": [],
            "dag_summary": {"weak_below": weak_below, "mastered_at": mastered_at},
        }

    def replay_cohort(
        self,
        nodes: dict[str, ConceptNodeData],
        attempts: list[AttemptEventData],
        *,
        params: BKTParamsData | None = None,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
    ) -> dict[str, object]:
        learner_ids = sorted({a.learner_id or "default" for a in attempts})
        return {
            "learners": [{"learner_id": lid} for lid in learner_ids],
            "aggregate_summary": {"learner_count": len(learner_ids), "attempts": len(attempts)},
        }

    def simulate_static_learner(
        self,
        nodes: dict[str, ConceptNodeData],
        true_mastery: dict[str, float],
        *,
        attempts_per_concept: int = 3,
        params: BKTParamsData | None = None,
        weak_below: float = 0.60,
        mastered_at: float = 0.80,
        seed: int = 42,
    ) -> dict[str, object]:
        return {
            "weak_detection": {"precision": 1.0, "recall": 1.0, "f1": 1.0},
            "root_gap_detection": {"precision": 1.0, "recall": 1.0, "f1": 1.0},
            "dag_validity_rate": 1.0,
            "trace": {"seed": seed, "attempts_per_concept": attempts_per_concept},
        }


def build_pack_with_questions(tmp_path: Path) -> Path:
    """Copy the real DS pack and add deterministic sample questions across all 4 formats."""
    pack_dir = tmp_path / "ds_pack"
    shutil.copytree(DS_PACK_DIR, pack_dir)
    qdir = pack_dir / "questions"
    qdir.mkdir(exist_ok=True)

    concepts = json.loads((pack_dir / "concepts.json").read_text(encoding="utf-8"))
    for idx, c in enumerate(concepts):
        cid = c["concept_id"]
        co_ids = c["co_ids"]
        questions: list[dict[str, Any]] = [
            {
                "id": f"{cid}_01",
                "concept_id": cid,
                "difficulty": "easy",
                "format": "mcq",
                "prompt": f"Basic conceptual check for {c['title']}.",
                "options": [
                    {"id": "a", "text": "Option A"},
                    {"id": "b", "text": "Option B"},
                ],
                "correct_option_id": "a",
                "solution_explanation": "Option A is correct.",
                "co_ids": co_ids,
                "tags": ["foundation"],
            },
            {
                "id": f"{cid}_02",
                "concept_id": cid,
                "difficulty": "medium",
                "format": "trace_output",
                "prompt": f"Trace the C++17 snippet output for {c['title']}.",
                "code_snippet": "int x = 2 + 3; std::cout << x;",
                "code_language": "cpp17",
                "expected_answer": "5",
                "normalize": "trim_collapse_ws",
                "solution_explanation": "2 + 3 evaluates to 5.",
                "co_ids": co_ids,
                "tags": ["trace"],
            },
        ]
        if idx == 0:
            questions.extend(
                [
                    {
                        "id": f"{cid}_03",
                        "concept_id": cid,
                        "difficulty": "medium",
                        "format": "complexity",
                        "prompt": f"Select the time complexity for {c['title']}.",
                        "options": [
                            {"id": "a", "text": "O(1)"},
                            {"id": "b", "text": "O(n)"},
                        ],
                        "correct_option_id": "a",
                        "solution_explanation": "Constant time O(1).",
                        "co_ids": co_ids,
                        "tags": ["complexity"],
                    },
                    {
                        "id": f"{cid}_04",
                        "concept_id": cid,
                        "difficulty": "hard",
                        "format": "fill_blank",
                        "prompt": f"Name the keyword for {c['title']} constant.",
                        "accepted_answers": ["const", "constexpr"],
                        "normalize": "exact_case_insensitive",
                        "solution_explanation": "const or constexpr.",
                        "co_ids": co_ids,
                        "tags": ["syntax"],
                    },
                ]
            )
        (qdir / f"{cid}.json").write_text(
            json.dumps({"concept_id": cid, "questions": questions}),
            encoding="utf-8",
        )
    return pack_dir


@pytest.fixture()
def seeded_session(tmp_path: Path) -> Generator[Session, None, None]:
    db_file = tmp_path / "test_api.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
    )

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn: Any, _rec: Any) -> None:
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    pack_dir = build_pack_with_questions(tmp_path)
    with factory() as session:
        load_course_pack(session, pack_dir=pack_dir)
        yield session
    engine.dispose()


@pytest.fixture()
def api_client(seeded_session: Session) -> Generator[TestClient, None, None]:
    app = FastAPI()
    app.include_router(api_router)
    app.dependency_overrides[get_db] = lambda: seeded_session
    app.dependency_overrides[get_engine_port] = lambda: StubEngine()
    with TestClient(app) as client:
        yield client
