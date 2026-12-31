"""End-to-end API tests covering Routes 2-16, auth, is_repeat, LLM fallback, and Sandbox."""

from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.engine_port import get_engine_port
from app.api.router import api_router
from app.api.services import get_llm_service
from app.db.session import get_db
from app.llm import LLMService
from app.models import Attempt, Learner, MasteryState, Recommendation
from tests.api.conftest import StubEngine


class _FailingLLMClient:
    def rewrite(self, prompt: str, *, timeout_seconds: float) -> str:
        raise RuntimeError("simulated provider outage")


def _create_learner(
    client: TestClient, *, name: str = "Arnav", email: str = "arnav@example.edu"
) -> tuple[str, str]:
    res = client.post(
        "/api/v1/learners",
        json={"name": name, "email": email, "course_slug": "ds"},
    )
    assert res.status_code == 201
    body = res.json()
    return str(body["learner_id"]), str(body["session_token"])


def test_course_and_graph_endpoints(api_client: TestClient) -> None:
    res = api_client.get("/api/v1/courses/ds")
    assert res.status_code == 200
    body = res.json()
    assert body["slug"] == "ds"
    assert len(body["course_outcomes"]) == 6
    assert body["bkt_defaults"]["p_init"] == 0.3

    assert api_client.get("/api/v1/courses/unknown").status_code == 404

    graph = api_client.get("/api/v1/courses/ds/graph")
    assert graph.status_code == 200
    gbody = graph.json()
    assert len(gbody["nodes"]) == 20
    assert len(gbody["edges"]) == 34


def test_learner_auth_and_duplicate_emails(
    api_client: TestClient, seeded_session: Session
) -> None:
    id1, tok1 = _create_learner(api_client, name="Alice", email="dup@example.edu")
    id2, tok2 = _create_learner(api_client, name="Bob", email="dup@example.edu")
    assert id1 != id2
    assert tok1 != tok2

    # Stored token must be hashed, never plaintext
    learner1 = seeded_session.scalar(select(Learner).where(Learner.id == id1))
    assert learner1 is not None
    assert learner1.session_token_hash != tok1
    assert len(learner1.session_token_hash) == 64

    # Past target_date is rejected (422); today is accepted (201)
    past = (date.today() - timedelta(days=1)).isoformat()
    today = date.today().isoformat()
    bad_date = api_client.post(
        "/api/v1/learners",
        json={
            "name": "Past",
            "email": "past@example.edu",
            "course_slug": "ds",
            "target_date": past,
        },
    )
    assert bad_date.status_code == 422
    ok_date = api_client.post(
        "/api/v1/learners",
        json={"name": "Now", "email": "now@example.edu", "course_slug": "ds", "target_date": today},
    )
    assert ok_date.status_code == 201

    # Missing token -> 401
    assert api_client.get(f"/api/v1/learners/{id1}/profile").status_code == 401
    # Cross-learner / invalid token -> 403
    assert (
        api_client.get(
            f"/api/v1/learners/{id1}/profile",
            headers={"X-Learner-Token": tok2},
        ).status_code
        == 403
    )
    # Valid token -> 200
    prof = api_client.get(
        f"/api/v1/learners/{id1}/profile",
        headers={"X-Learner-Token": tok1},
    )
    assert prof.status_code == 200
    assert prof.json()["summary"]["observed_count"] == 0


def test_diagnostic_practice_repeat_learnpath_and_progress_flow(
    api_client: TestClient, seeded_session: Session
) -> None:
    learner_id, token = _create_learner(api_client)
    headers = {"X-Learner-Token": token}

    # 1. Start quick diagnostic (no answer keys leaked)
    diag_get = api_client.get(
        f"/api/v1/learners/{learner_id}/diagnostic?mode=quick", headers=headers
    )
    assert diag_get.status_code == 200
    qlist = diag_get.json()["questions"]
    assert len(qlist) == 12
    for q in qlist:
        assert "correct_option_id" not in q
        assert "expected_answer" not in q
        assert "solution_explanation" not in q

    # 2. Submit diagnostic (mix of correct, wrong, and skipped)
    answers = []
    for idx, q in enumerate(qlist):
        if idx == 0:
            answers.append({"question_id": q["id"], "answer": "a", "skipped": False})
        elif idx == 1:
            answers.append({"question_id": q["id"], "answer": None, "skipped": True})
        else:
            answers.append({"question_id": q["id"], "answer": "b", "skipped": False})

    diag_post = api_client.post(
        f"/api/v1/learners/{learner_id}/diagnostic",
        headers=headers,
        json={"mode": "quick", "answers": answers},
    )
    assert diag_post.status_code == 200
    dbody = diag_post.json()
    assert dbody["profile"]["summary"]["observed_count"] == 12
    assert dbody["profile"]["summary"]["inferred_count"] == 8
    assert dbody["learnpath"]["status"] == "active"
    assert len(dbody["results"]) == 12

    # 3. Practice next & is_repeat exhaustion on prog_basics (4 questions seeded)
    seen_ids: list[str] = []
    for step in range(4):
        nxt = api_client.get(
            f"/api/v1/learners/{learner_id}/practice/next?concept_slug=prog_basics",
            headers=headers,
        )
        assert nxt.status_code == 200
        nbody = nxt.json()
        if step == 0:
            # prog_basics_01 was already seen in diagnostic
            assert nbody["is_repeat"] is False
        qid = nbody["question"]["id"]
        seen_ids.append(qid)
        ans_val = "a" if nbody["question"]["format"] in {"mcq", "complexity"} else (
            "5" if nbody["question"]["format"] == "trace_output" else "const"
        )
        sub = api_client.post(
            f"/api/v1/learners/{learner_id}/assess/answer",
            headers=headers,
            json={"question_id": qid, "answer": ans_val, "mode": "practice", "is_repeat": False},
        )
        assert sub.status_code == 200
        assert sub.json()["is_correct"] is True

    # Once all 4 prog_basics questions are seen, next call must return is_repeat=True
    rep = api_client.get(
        f"/api/v1/learners/{learner_id}/practice/next?concept_slug=prog_basics",
        headers=headers,
    )
    assert rep.status_code == 200
    assert rep.json()["is_repeat"] is True

    # 4. Learnpath and Progress endpoints
    lp = api_client.get(f"/api/v1/learners/{learner_id}/learnpath", headers=headers)
    assert lp.status_code == 200
    assert lp.json()["status"] == "active"

    prog = api_client.get(f"/api/v1/learners/{learner_id}/progress", headers=headers)
    assert prog.status_code == 200
    pbody = prog.json()
    assert len(pbody["series"]) == 16  # 12 diagnostic + 4 practice
    assert any(d["concept_id"] == "prog_basics" for d in pbody["deltas"])
    assert len(pbody["co_accuracy"]) == 6

    # Append-only verification: all 16 attempts remain intact
    att_count = seeded_session.scalar(
        select(func.count(Attempt.id)).where(Attempt.learner_id == learner_id)
    )
    assert att_count == 16
    assert (
        seeded_session.scalar(
            select(func.count(Recommendation.id)).where(
                Recommendation.learner_id == learner_id
            )
        )
        >= 2
    )


def test_llm_fallback_on_provider_error(seeded_session: Session) -> None:
    app = FastAPI()
    app.include_router(api_router)
    app.dependency_overrides[get_db] = lambda: seeded_session
    app.dependency_overrides[get_engine_port] = lambda: StubEngine()
    app.dependency_overrides[get_llm_service] = lambda: LLMService(
        provider="gemini", client=_FailingLLMClient()
    )
    with TestClient(app) as client:
        learner_id, token = _create_learner(client)
        lp = client.get(
            f"/api/v1/learners/{learner_id}/learnpath",
            headers={"X-Learner-Token": token},
        )
        assert lp.status_code == 200
        items = lp.json()["items"]
        assert len(items) > 0
        assert all(item["rationale_source"] == "template" for item in items)


def test_sandbox_routes_and_upload_limits(
    api_client: TestClient, seeded_session: Session
) -> None:
    # Presets match data/fixtures/presets.json verbatim
    presets = api_client.get("/api/v1/sandbox/presets")
    assert presets.status_code == 200
    expected_presets = json.loads(
        (Path(__file__).resolve().parents[3] / "data" / "fixtures" / "presets.json").read_text(
            encoding="utf-8"
        )
    )
    assert presets.json()["presets"] == expected_presets

    # Reject invalid threshold ordering (explicit pair and single override vs default 0.80)
    bad_pair = api_client.post(
        "/api/v1/sandbox/replay",
        json={
            "course_slug": "ds",
            "bkt_overrides": {"weak_below": 0.80, "mastered_at": 0.80},
            "attempts": [{"concept_id": "prog_basics", "difficulty": "easy", "is_correct": True}],
        },
    )
    assert bad_pair.status_code == 400
    bad_single = api_client.post(
        "/api/v1/sandbox/replay",
        json={
            "course_slug": "ds",
            "bkt_overrides": {"weak_below": 0.85},
            "attempts": [{"concept_id": "prog_basics", "difficulty": "easy", "is_correct": True}],
        },
    )
    assert bad_single.status_code == 400

    # Questions (no answer keys)
    qs = api_client.post(
        "/api/v1/sandbox/questions",
        json={"concept_slugs": ["prog_basics", "arrays_indexing"], "limit_per_concept": 1},
    )
    assert qs.status_code == 200
    assert len(qs.json()["questions"]) == 2
    assert "correct_option_id" not in qs.json()["questions"][0]

    # Stateless grade must not write to learners/attempts/mastery_state
    before_learners = seeded_session.scalar(select(func.count(Learner.id)))
    before_attempts = seeded_session.scalar(select(func.count(Attempt.id)))
    before_mastery = seeded_session.scalar(select(func.count(MasteryState.learner_id)))

    grade = api_client.post(
        "/api/v1/sandbox/grade",
        json={"answers": [{"question_id": "prog_basics_01", "answer": "a"}]},
    )
    assert grade.status_code == 200
    assert grade.json()["results"][0]["is_correct"] is True

    assert seeded_session.scalar(select(func.count(Learner.id))) == before_learners
    assert seeded_session.scalar(select(func.count(Attempt.id))) == before_attempts
    assert seeded_session.scalar(select(func.count(MasteryState.learner_id))) == before_mastery

    # Replay JSON (single learner)
    rep_json = api_client.post(
        "/api/v1/sandbox/replay",
        json={
            "attempts": [
                {"concept_id": "prog_basics", "difficulty": "easy", "is_correct": True}
            ]
        },
    )
    assert rep_json.status_code == 200
    assert rep_json.json()["attempt_count"] == 1

    # Replay CSV (multi-learner cohort)
    csv_bytes = (
        b"learner_id,concept_id,difficulty,is_correct\n"
        b"s1,prog_basics,easy,true\n"
        b"s2,arrays_indexing,medium,false\n"
    )
    rep_csv = api_client.post(
        "/api/v1/sandbox/replay",
        files={"file": ("cohort.csv", csv_bytes, "text/csv")},
    )
    assert rep_csv.status_code == 200
    assert rep_csv.json()["aggregate_summary"]["learner_count"] == 2

    # 413 when upload exceeds 1 MB
    oversize_bytes = b"learner_id,concept_id,difficulty,is_correct\n" + (b"x" * 1_100_000)
    too_big = api_client.post(
        "/api/v1/sandbox/replay",
        files={"file": ("big.csv", oversize_bytes, "text/csv")},
    )
    assert too_big.status_code == 413

    # 400 when CSV exceeds 5,000 rows
    rows = ["concept_id,difficulty,is_correct"] + ["prog_basics,easy,true"] * 5001
    too_many_rows = "\n".join(rows).encode("utf-8")
    assert len(too_many_rows) < 1_048_576
    over_rows = api_client.post(
        "/api/v1/sandbox/replay",
        files={"file": ("many.csv", too_many_rows, "text/csv")},
    )
    assert over_rows.status_code == 400

    # Simulate
    sim = api_client.post(
        "/api/v1/sandbox/simulate",
        json={
            "course_slug": "ds",
            "true_mastery": {"prog_basics": 0.9, "arrays_indexing": 0.25},
            "attempts_per_concept": 3,
            "seed": 42,
        },
    )
    assert sim.status_code == 200
    assert sim.json()["dag_validity_rate"] == 1.0
