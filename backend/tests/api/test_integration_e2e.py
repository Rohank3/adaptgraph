"""Full-stack backend E2E integration test using real app, M3 engine, and DS pack."""

from __future__ import annotations

from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, select
from sqlalchemy.orm import Session, sessionmaker

from app.db.base import Base
from app.db.seed import DEFAULT_PACK_DIR, load_course_pack
from app.db.session import get_db
from app.main import create_app
from app.models import Attempt, Concept, MasteryState, Question, Recommendation


def _correct_answer_for(question: Question) -> str:
    key = question.answer_key_json
    if question.format in {"mcq", "complexity"}:
        return str(key["correct_option_id"])
    if question.format == "trace_output":
        return str(key["expected_answer"])
    if question.format == "fill_blank":
        return str(key["accepted_answers"][0])
    raise ValueError(f"Unsupported format: {question.format}")


def _wrong_answer_for(question: Question) -> str:
    correct = _correct_answer_for(question)
    if question.format in {"mcq", "complexity"} and question.options_json:
        for opt in question.options_json:
            if opt["id"] != correct:
                return str(opt["id"])
    return "__incorrect_answer__"


@pytest.fixture()
def real_e2e_client(
    tmp_path: Path,
) -> Generator[tuple[TestClient, Session], None, None]:
    db_file = tmp_path / "e2e_integration.db"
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

    with factory() as session:
        summary = load_course_pack(session, pack_dir=DEFAULT_PACK_DIR)
        assert summary.course_slug == "ds"
        assert summary.outcomes_count == 6
        assert summary.concepts_count == 20
        assert summary.edges_count == 34
        assert summary.questions_count == 120

        app = create_app()
        app.dependency_overrides[get_db] = lambda: session
        with TestClient(app) as client:
            yield client, session

    engine.dispose()


def test_full_e2e_diagnostic_practice_learnpath_progress_sandbox(
    real_e2e_client: tuple[TestClient, Session],
) -> None:
    client, session = real_e2e_client

    # Stage A: Health, course metadata, and learner creation
    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    course_res = client.get("/api/v1/courses/ds")
    assert course_res.status_code == 200
    assert len(course_res.json()["course_outcomes"]) == 6

    graph_res = client.get("/api/v1/courses/ds/graph")
    assert graph_res.status_code == 200
    assert len(graph_res.json()["nodes"]) == 20
    assert len(graph_res.json()["edges"]) == 34

    learner_res = client.post(
        "/api/v1/learners",
        json={
            "name": "E2E Student",
            "email": "e2e@example.edu",
            "course_slug": "ds",
        },
    )
    assert learner_res.status_code == 201
    learner_body = learner_res.json()
    learner_id = str(learner_body["learner_id"])
    headers = {"X-Learner-Token": str(learner_body["session_token"])}
    assert learner_body["course_slug"] == "ds"

    # Stage B: Quick diagnostic (12 stratified questions from real M6 pack)
    diag_get = client.get(
        f"/api/v1/learners/{learner_id}/diagnostic?mode=quick", headers=headers
    )
    assert diag_get.status_code == 200
    diag_questions = diag_get.json()["questions"]
    assert len(diag_questions) == 12

    diag_answers: list[dict[str, object]] = []
    for idx, q_pub in enumerate(diag_questions):
        q_row = session.scalar(select(Question).where(Question.id == q_pub["id"]))
        assert q_row is not None
        if idx == 0:
            # prog_basics answered wrong -> observed root gap
            diag_answers.append(
                {"question_id": q_pub["id"], "answer": _wrong_answer_for(q_row), "skipped": False}
            )
        elif idx == 1:
            # second concept skipped -> observed weak, excluded from recent accuracy denominator
            diag_answers.append(
                {"question_id": q_pub["id"], "answer": None, "skipped": True}
            )
        else:
            diag_answers.append(
                {"question_id": q_pub["id"], "answer": _correct_answer_for(q_row), "skipped": False}
            )

    diag_post = client.post(
        f"/api/v1/learners/{learner_id}/diagnostic",
        headers=headers,
        json={"mode": "quick", "answers": diag_answers},
    )
    assert diag_post.status_code == 200
    diag_body = diag_post.json()
    assert diag_body["profile"]["summary"]["observed_count"] == 12
    assert diag_body["profile"]["summary"]["inferred_count"] == 8
    assert diag_body["learnpath"]["status"] == "active"
    assert "prog_basics" in diag_body["learnpath"]["root_gaps"]

    assert (
        session.scalar(
            select(func.count(Attempt.id)).where(Attempt.learner_id == learner_id)
        )
        == 12
    )
    assert (
        session.scalar(
            select(func.count(MasteryState.learner_id)).where(
                MasteryState.learner_id == learner_id
            )
        )
        == 20
    )
    assert (
        session.scalar(
            select(func.count(Recommendation.id)).where(
                Recommendation.learner_id == learner_id
            )
        )
        == 1
    )

    # Stage C: Practice on prog_basics (persistent gap -> 3 non-repeat correct -> repeat)
    prog_concept = session.scalar(select(Concept).where(Concept.slug == "prog_basics"))
    assert prog_concept is not None

    # First practice wrong -> consecutive_wrong=2 -> flags is_persistent_gap=True
    p_wrong_next = client.get(
        f"/api/v1/learners/{learner_id}/practice/next?concept_slug=prog_basics",
        headers=headers,
    )
    assert p_wrong_next.status_code == 200
    assert p_wrong_next.json()["is_repeat"] is False
    q_wrong_id = p_wrong_next.json()["question"]["id"]
    q_wrong_row = session.scalar(select(Question).where(Question.id == q_wrong_id))
    assert q_wrong_row is not None

    p_wrong_sub = client.post(
        f"/api/v1/learners/{learner_id}/assess/answer",
        headers=headers,
        json={
            "question_id": q_wrong_id,
            "answer": _wrong_answer_for(q_wrong_row),
            "mode": "practice",
        },
    )
    assert p_wrong_sub.status_code == 200
    assert p_wrong_sub.json()["is_correct"] is False
    assert p_wrong_sub.json()["is_persistent_gap"] is True
    assert p_wrong_sub.json()["target_difficulty"] == "easy"

    # Three consecutive non-repeat correct answers promote easy -> medium and clear gap
    prev_bkt = float(p_wrong_sub.json()["bkt_after"])
    for step in range(3):
        nxt = client.get(
            f"/api/v1/learners/{learner_id}/practice/next?concept_slug=prog_basics",
            headers=headers,
        )
        assert nxt.status_code == 200
        assert nxt.json()["is_repeat"] is False
        qid = nxt.json()["question"]["id"]
        q_row = session.scalar(select(Question).where(Question.id == qid))
        assert q_row is not None
        sub = client.post(
            f"/api/v1/learners/{learner_id}/assess/answer",
            headers=headers,
            json={
                "question_id": qid,
                "answer": _correct_answer_for(q_row),
                "mode": "practice",
            },
        )
        assert sub.status_code == 200
        sbody = sub.json()
        assert sbody["is_correct"] is True
        assert sbody["bkt_after"] > prev_bkt
        prev_bkt = float(sbody["bkt_after"])
        if step == 2:
            assert sbody["target_difficulty"] == "medium"
            assert sbody["is_persistent_gap"] is False

    # Exhaust remaining unseen prog_basics question, then verify is_repeat=True
    last_unseen = client.get(
        f"/api/v1/learners/{learner_id}/practice/next?concept_slug=prog_basics",
        headers=headers,
    )
    assert last_unseen.status_code == 200
    assert last_unseen.json()["is_repeat"] is False
    last_qid = last_unseen.json()["question"]["id"]
    last_q_row = session.scalar(select(Question).where(Question.id == last_qid))
    assert last_q_row is not None
    assert (
        client.post(
            f"/api/v1/learners/{learner_id}/assess/answer",
            headers=headers,
            json={
                "question_id": last_qid,
                "answer": _correct_answer_for(last_q_row),
                "mode": "practice",
            },
        ).status_code
        == 200
    )

    rep_next = client.get(
        f"/api/v1/learners/{learner_id}/practice/next?concept_slug=prog_basics",
        headers=headers,
    )
    assert rep_next.status_code == 200
    assert rep_next.json()["is_repeat"] is True
    rep_qid = rep_next.json()["question"]["id"]
    rep_q_row = session.scalar(select(Question).where(Question.id == rep_qid))
    assert rep_q_row is not None
    rep_sub = client.post(
        f"/api/v1/learners/{learner_id}/assess/answer",
        headers=headers,
        json={
            "question_id": rep_qid,
            "answer": _correct_answer_for(rep_q_row),
            "mode": "practice",
            "is_repeat": False,  # Server must override to True
        },
    )
    assert rep_sub.status_code == 200
    latest_attempt = session.scalar(
        select(Attempt)
        .where(Attempt.learner_id == learner_id)
        .order_by(Attempt.created_at.desc(), Attempt.id.desc())
        .limit(1)
    )
    assert latest_attempt is not None
    assert latest_attempt.is_repeat is True

    # Stage D: GET /learnpath (read-only, reflects recent accuracy on skipped/attempted items)
    rec_count_before = session.scalar(
        select(func.count(Recommendation.id)).where(
            Recommendation.learner_id == learner_id
        )
    )
    lp1 = client.get(f"/api/v1/learners/{learner_id}/learnpath", headers=headers)
    lp2 = client.get(f"/api/v1/learners/{learner_id}/learnpath", headers=headers)
    assert lp1.status_code == 200
    assert lp2.status_code == 200
    assert lp1.json() == lp2.json()
    assert lp1.json()["status"] == "active"
    assert len(lp1.json()["items"]) > 0
    assert (
        session.scalar(
            select(func.count(Recommendation.id)).where(
                Recommendation.learner_id == learner_id
            )
        )
        == rec_count_before
    )

    # Stage E: GET /progress
    total_attempts = session.scalar(
        select(func.count(Attempt.id)).where(Attempt.learner_id == learner_id)
    )
    prog_res = client.get(f"/api/v1/learners/{learner_id}/progress", headers=headers)
    assert prog_res.status_code == 200
    prog_body = prog_res.json()
    assert len(prog_body["series"]) == total_attempts
    prog_delta = next(d for d in prog_body["deltas"] if d["concept_id"] == "prog_basics")
    assert prog_delta["latest_bkt"] > prog_delta["pre_bkt"]
    assert len(prog_body["co_accuracy"]) == 6
    co1 = next(c for c in prog_body["co_accuracy"] if c["code"] == "CO1")
    assert co1["total_count"] > 0

    # Stage F: Sandbox (real M3 execution, zero mutation of learner state)
    mastery_snapshot = {
        ms.concept_id: ms.mastery_score
        for ms in session.scalars(
            select(MasteryState).where(MasteryState.learner_id == learner_id)
        )
    }

    sim_res = client.post(
        "/api/v1/sandbox/simulate",
        json={
            "course_slug": "ds",
            "true_mastery": {"prog_basics": 0.90, "arrays_indexing": 0.25},
            "attempts_per_concept": 3,
            "seed": 42,
        },
    )
    assert sim_res.status_code == 200
    sim_body = sim_res.json()
    assert sim_body["dag_validity_rate"] == 1.0
    assert "weak_detection" in sim_body
    assert "root_gap_detection" in sim_body

    replay_res = client.post(
        "/api/v1/sandbox/replay",
        json={
            "course_slug": "ds",
            "attempts": [
                {"concept_id": "prog_basics", "difficulty": "easy", "is_correct": True},
                {"concept_id": "arrays_indexing", "difficulty": "easy", "is_correct": False},
            ],
        },
    )
    assert replay_res.status_code == 200
    assert replay_res.json()["attempt_count"] == 2
    assert "dag_summary" in replay_res.json()

    # Learner state must remain completely untouched by Sandbox calls
    assert (
        session.scalar(
            select(func.count(Attempt.id)).where(Attempt.learner_id == learner_id)
        )
        == total_attempts
    )
    mastery_after = {
        ms.concept_id: ms.mastery_score
        for ms in session.scalars(
            select(MasteryState).where(MasteryState.learner_id == learner_id)
        )
    }
    assert mastery_after == mastery_snapshot
