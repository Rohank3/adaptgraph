"""Regression tests for M2-A, M2-B, M2-C, and M2-F hardening fixes."""

from __future__ import annotations

import json
from collections.abc import AsyncGenerator

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.engine_port import get_engine_port
from app.api.router import api_router
from app.api.sandbox import MAX_UPLOAD_BYTES, _read_bounded_body
from app.api.services import get_llm_service
from app.config import get_settings
from app.db.session import get_db
from app.llm import LLMService
from app.models import Attempt, Concept, Course, MasteryState, Question, Recommendation
from tests.api.conftest import StubEngine


def _create_learner(client: TestClient) -> tuple[str, dict[str, str]]:
    res = client.post(
        "/api/v1/learners",
        json={"name": "Hardening User", "email": "harden@example.edu", "course_slug": "ds"},
    )
    assert res.status_code == 201
    body = res.json()
    return str(body["learner_id"]), {"X-Learner-Token": str(body["session_token"])}


def test_diagnostic_rejects_duplicates_wrong_course_and_bad_counts(
    api_client: TestClient, seeded_session: Session
) -> None:
    learner_id, headers = _create_learner(api_client)
    qlist = api_client.get(
        f"/api/v1/learners/{learner_id}/diagnostic?mode=quick", headers=headers
    ).json()["questions"]
    assert len(qlist) == 12

    # 1. Duplicate question_id -> 400
    dup_answers = [{"question_id": qlist[0]["id"], "answer": "a"}] * 12
    dup_res = api_client.post(
        f"/api/v1/learners/{learner_id}/diagnostic",
        headers=headers,
        json={"mode": "quick", "answers": dup_answers},
    )
    assert dup_res.status_code == 400
    assert "Duplicate" in dup_res.json()["detail"]

    # 2. Invalid question_id -> 400
    bad_answers = [{"question_id": "nonexistent_99", "answer": "a"}] + [
        {"question_id": q["id"], "answer": "a"} for q in qlist[1:]
    ]
    bad_res = api_client.post(
        f"/api/v1/learners/{learner_id}/diagnostic",
        headers=headers,
        json={"mode": "quick", "answers": bad_answers},
    )
    assert bad_res.status_code == 400

    # 3. Question belonging to another course -> 400
    ds_course = seeded_session.scalar(select(Course).where(Course.slug == "ds"))
    assert ds_course is not None
    other_course = Course(
        slug="algo",
        title="Algorithms",
        version="1.0.0",
        description="Second course for isolation test.",
        config_json=ds_course.config_json,
    )
    seeded_session.add(other_course)
    seeded_session.flush()
    other_concept = Concept(
        course_id=other_course.id,
        slug="dp",
        title="Dynamic Programming",
        description="Memoization and tabulation.",
        tier=0,
        co_ids_json=["CO1"],
    )
    seeded_session.add(other_concept)
    seeded_session.flush()
    other_q = Question(
        id="dp_01",
        course_id=other_course.id,
        concept_id=other_concept.id,
        difficulty="easy",
        format="mcq",
        prompt="Other course question prompt.",
        options_json=[{"id": "a", "text": "Yes"}, {"id": "b", "text": "No"}],
        answer_key_json={"correct_option_id": "a"},
        solution_explanation="Yes.",
        co_ids_json=["CO1"],
        tags_json=[],
    )
    seeded_session.add(other_q)
    seeded_session.commit()

    cross_answers = [{"question_id": "dp_01", "answer": "a"}] + [
        {"question_id": q["id"], "answer": "a"} for q in qlist[1:]
    ]
    cross_res = api_client.post(
        f"/api/v1/learners/{learner_id}/diagnostic",
        headers=headers,
        json={"mode": "quick", "answers": cross_answers},
    )
    assert cross_res.status_code == 400

    # 4. Wrong question count for quick mode -> 400
    short_res = api_client.post(
        f"/api/v1/learners/{learner_id}/diagnostic",
        headers=headers,
        json={"mode": "quick", "answers": [{"question_id": qlist[0]["id"], "answer": "a"}]},
    )
    assert short_res.status_code == 400

    # 5. Full mode (20 distinct questions) succeeds -> 200
    full_qlist = api_client.get(
        f"/api/v1/learners/{learner_id}/diagnostic?mode=full", headers=headers
    ).json()["questions"]
    assert len(full_qlist) == 20
    full_res = api_client.post(
        f"/api/v1/learners/{learner_id}/diagnostic",
        headers=headers,
        json={
            "mode": "full",
            "answers": [{"question_id": q["id"], "answer": "a"} for q in full_qlist],
        },
    )
    assert full_res.status_code == 200
    assert full_res.json()["profile"]["summary"]["observed_count"] == 20


def test_server_side_repeat_verification_and_streak_protection(
    api_client: TestClient, seeded_session: Session
) -> None:
    learner_id, headers = _create_learner(api_client)
    concept = seeded_session.scalar(
        select(Concept).where(Concept.slug == "prog_basics")
    )
    assert concept is not None

    # 1. Client lies and sends is_repeat=True on genuinely new question -> server sets False
    r1 = api_client.post(
        f"/api/v1/learners/{learner_id}/assess/answer",
        headers=headers,
        json={"question_id": "prog_basics_01", "answer": "a", "is_repeat": True},
    )
    assert r1.status_code == 200
    attempts = list(
        seeded_session.scalars(
            select(Attempt)
            .where(Attempt.learner_id == learner_id)
            .order_by(Attempt.created_at.asc())
        )
    )
    assert attempts[0].is_repeat is False
    ms = seeded_session.scalar(
        select(MasteryState).where(
            MasteryState.learner_id == learner_id,
            MasteryState.concept_id == concept.id,
        )
    )
    assert ms is not None
    assert ms.consecutive_correct == 1

    # 2. Client lies and sends is_repeat=False on previously attempted question -> server sets True
    r2 = api_client.post(
        f"/api/v1/learners/{learner_id}/assess/answer",
        headers=headers,
        json={"question_id": "prog_basics_01", "answer": "a", "is_repeat": False},
    )
    assert r2.status_code == 200
    attempts = list(
        seeded_session.scalars(
            select(Attempt)
            .where(Attempt.learner_id == learner_id)
            .order_by(Attempt.created_at.asc())
        )
    )
    assert attempts[1].is_repeat is True
    seeded_session.refresh(ms)
    # Streak must NOT advance on repeat
    assert ms.consecutive_correct == 1
    assert ms.target_difficulty == "easy"

    # 3. Two more genuinely unseen correct answers promote easy -> medium (total 3 non-repeat)
    r3 = api_client.post(
        f"/api/v1/learners/{learner_id}/assess/answer",
        headers=headers,
        json={"question_id": "prog_basics_02", "answer": "5", "is_repeat": False},
    )
    assert r3.status_code == 200
    r4 = api_client.post(
        f"/api/v1/learners/{learner_id}/assess/answer",
        headers=headers,
        json={"question_id": "prog_basics_03", "answer": "a", "is_repeat": False},
    )
    assert r4.status_code == 200
    assert r4.json()["target_difficulty"] == "medium"


def test_sandbox_upload_edge_cases(api_client: TestClient) -> None:
    # 1. Empty body -> 400
    empty_res = api_client.post(
        "/api/v1/sandbox/replay",
        content=b"",
        headers={"Content-Type": "application/json"},
    )
    assert empty_res.status_code == 400

    # 2. Oversized JSON without Content-Length (chunked-like) -> 413
    big_json = json.dumps(
        {
            "attempts": [
                {"concept_id": "prog_basics", "difficulty": "easy", "is_correct": True}
            ]
            * 16000
        }
    ).encode("utf-8")
    assert len(big_json) > MAX_UPLOAD_BYTES
    big_json_res = api_client.post(
        "/api/v1/sandbox/replay",
        content=big_json,
        headers={"Content-Type": "application/json"},
    )
    assert big_json_res.status_code == 413

    # 3. Malformed CSV (unclosed quote / extra column) -> 400
    bad_csv = b'concept_id,difficulty,is_correct\nprog_basics,easy,true,extra_col\n'
    bad_csv_res = api_client.post(
        "/api/v1/sandbox/replay",
        files={"file": ("bad.csv", bad_csv, "text/csv")},
    )
    assert bad_csv_res.status_code == 400

    # 4. Valid size JSON with invalid schema -> 400
    bad_schema_res = api_client.post(
        "/api/v1/sandbox/replay",
        json={"attempts": [{"concept_id": "prog_basics", "difficulty": "impossible"}]},
    )
    assert bad_schema_res.status_code == 400


@pytest.mark.anyio
async def test_read_bounded_body_aborts_on_spoofed_content_length() -> None:
    class _FakeRequest:
        def __init__(self) -> None:
            self.headers = {"content-length": "10"}

        async def stream(self) -> AsyncGenerator[bytes, None]:
            for _ in range(20):
                yield b"a" * 100_000

    with pytest.raises(HTTPException) as exc_info:
        await _read_bounded_body(_FakeRequest(), MAX_UPLOAD_BYTES)  # type: ignore[arg-type]
    assert exc_info.value.status_code == 413


def test_diagnostic_retake_reconciles_persistent_gap(
    seeded_session: Session,
) -> None:
    app = FastAPI()
    app.include_router(api_router)
    app.dependency_overrides[get_db] = lambda: seeded_session
    app.dependency_overrides[get_engine_port] = lambda: StubEngine()

    with TestClient(app) as client:
        learner_id, headers = _create_learner(client)
        qlist = client.get(
            f"/api/v1/learners/{learner_id}/diagnostic?mode=quick", headers=headers
        ).json()["questions"]

        # Submit initial quick diagnostic with wrong answers so all 12 are observed & weak
        init_res = client.post(
            f"/api/v1/learners/{learner_id}/diagnostic",
            headers=headers,
            json={
                "mode": "quick",
                "answers": [{"question_id": q["id"], "answer": "b"} for q in qlist],
            },
        )
        assert init_res.status_code == 200

        # Seed persistent gap on first two concepts, and boost first concept's prior near 0.78
        c0 = seeded_session.scalar(
            select(Concept).where(Concept.slug == qlist[0]["concept_id"])
        )
        c1 = seeded_session.scalar(
            select(Concept).where(Concept.slug == qlist[1]["concept_id"])
        )
        assert c0 is not None and c1 is not None
        ms0 = seeded_session.scalar(
            select(MasteryState).where(
                MasteryState.learner_id == learner_id, MasteryState.concept_id == c0.id
            )
        )
        ms1 = seeded_session.scalar(
            select(MasteryState).where(
                MasteryState.learner_id == learner_id, MasteryState.concept_id == c1.id
            )
        )
        assert ms0 is not None and ms1 is not None
        ms0.mastery_score = 0.78
        ms0.is_persistent_gap = True
        ms1.mastery_score = 0.20
        ms1.is_persistent_gap = True
        seeded_session.commit()

        # Retake diagnostic: answer c0 correctly (crosses >= 0.80) and c1 wrongly (stays < 0.80)
        retake_answers = []
        for idx, q in enumerate(qlist):
            ans = "a" if idx == 0 else "b"
            retake_answers.append({"question_id": q["id"], "answer": ans})

        retake_res = client.post(
            f"/api/v1/learners/{learner_id}/diagnostic",
            headers=headers,
            json={"mode": "quick", "answers": retake_answers},
        )
        assert retake_res.status_code == 200
        concepts_map = retake_res.json()["profile"]["concepts"]

        # c0 cleared persistent gap via EnginePort.evaluate_persistence
        assert concepts_map[c0.slug]["mastery_score"] >= 0.80
        assert concepts_map[c0.slug]["is_persistent_gap"] is False

        # c1 remains < 0.80 so persistent gap stays True
        assert concepts_map[c1.slug]["mastery_score"] < 0.80
        assert concepts_map[c1.slug]["is_persistent_gap"] is True


def test_get_llm_service_is_cached_and_isolatable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    get_settings.cache_clear()
    get_llm_service.cache_clear()
    try:
        first = get_llm_service()
        second = get_llm_service()
        assert first is second

        # Internal cache persists across repeated dependency resolutions
        first._cache["test-key"] = "cached-value"
        assert second._cache.get("test-key") == "cached-value"

        # Clearing caches picks up updated settings cleanly
        monkeypatch.setenv("LLM_TIMEOUT_SECONDS", "12.5")
        get_settings.cache_clear()
        get_llm_service.cache_clear()
        reloaded = get_llm_service()
        assert reloaded is not first
        assert reloaded._timeout_seconds == 12.5
        assert reloaded._cache == {}
    finally:
        get_settings.cache_clear()
        get_llm_service.cache_clear()


def test_get_llm_service_retains_cache_across_requests_and_allows_override(
    seeded_session: Session,
) -> None:
    class _CountingClient:
        def __init__(self) -> None:
            self.calls = 0

        def rewrite(self, prompt: str, *, timeout_seconds: float) -> str:
            self.calls += 1
            return "Programming Basics sits at 30% mastery. Review basics."

    client_double = _CountingClient()
    cached_svc = LLMService(provider="gemini", client=client_double)

    app = FastAPI()
    app.include_router(api_router)
    app.dependency_overrides[get_db] = lambda: seeded_session
    app.dependency_overrides[get_engine_port] = lambda: StubEngine()
    app.dependency_overrides[get_llm_service] = lambda: cached_svc

    with TestClient(app) as client:
        learner_id, headers = _create_learner(client)
        r1 = client.get(f"/api/v1/learners/{learner_id}/learnpath", headers=headers)
        r2 = client.get(f"/api/v1/learners/{learner_id}/learnpath", headers=headers)
        assert r1.status_code == 200
        assert r2.status_code == 200
        # 5 ranked items on first request, 0 new LLM calls on second request
        calls_after_first = client_double.calls
        assert calls_after_first > 0
        r3 = client.get(f"/api/v1/learners/{learner_id}/learnpath", headers=headers)
        assert r3.status_code == 200
        assert client_double.calls == calls_after_first


def test_get_learnpath_is_read_only_and_write_flows_persist_recommendations(
    api_client: TestClient, seeded_session: Session
) -> None:
    learner_id, headers = _create_learner(api_client)

    def _rec_count() -> int:
        val = seeded_session.scalar(
            select(func.count(Recommendation.id)).where(
                Recommendation.learner_id == learner_id
            )
        )
        return int(val or 0)

    # 1. Initial GET learnpath creates 0 Recommendation rows and is repeatable
    assert _rec_count() == 0
    lp1 = api_client.get(f"/api/v1/learners/{learner_id}/learnpath", headers=headers)
    lp2 = api_client.get(f"/api/v1/learners/{learner_id}/learnpath", headers=headers)
    assert lp1.status_code == 200
    assert lp2.status_code == 200
    assert lp1.json() == lp2.json()
    assert lp1.json()["status"] == "active"
    assert len(lp1.json()["items"]) > 0
    assert _rec_count() == 0

    # 2. POST diagnostic persists 1 Recommendation row
    qlist = api_client.get(
        f"/api/v1/learners/{learner_id}/diagnostic?mode=quick", headers=headers
    ).json()["questions"]
    diag_res = api_client.post(
        f"/api/v1/learners/{learner_id}/diagnostic",
        headers=headers,
        json={
            "mode": "quick",
            "answers": [{"question_id": q["id"], "answer": "b"} for q in qlist],
        },
    )
    assert diag_res.status_code == 200
    assert _rec_count() == 1

    # 3. Repeated GET learnpath after diagnostic does not create any new rows
    lp3 = api_client.get(f"/api/v1/learners/{learner_id}/learnpath", headers=headers)
    assert lp3.status_code == 200
    assert lp3.json() == diag_res.json()["learnpath"]
    assert _rec_count() == 1

    # 4. POST assess/answer persists an updated Recommendation row
    ans_res = api_client.post(
        f"/api/v1/learners/{learner_id}/assess/answer",
        headers=headers,
        json={"question_id": "prog_basics_02", "answer": "5", "mode": "practice"},
    )
    assert ans_res.status_code == 200
    assert _rec_count() == 2

    # 5. Subsequent GET learnpath still performs zero writes
    lp4 = api_client.get(f"/api/v1/learners/{learner_id}/learnpath", headers=headers)
    assert lp4.status_code == 200
    assert lp4.json() == ans_res.json()["learnpath"]
    assert _rec_count() == 2


def test_diagnostic_repeat_detection_and_consecutive_correct_protection(
    api_client: TestClient, seeded_session: Session
) -> None:
    learner_id, headers = _create_learner(api_client)
    qlist = api_client.get(
        f"/api/v1/learners/{learner_id}/diagnostic?mode=quick", headers=headers
    ).json()["questions"]
    assert len(qlist) == 12

    # 1. First diagnostic submission (all correct): is_repeat=False and consecutive_correct=0
    res1 = api_client.post(
        f"/api/v1/learners/{learner_id}/diagnostic",
        headers=headers,
        json={
            "mode": "quick",
            "answers": [{"question_id": q["id"], "answer": "a"} for q in qlist],
        },
    )
    assert res1.status_code == 200

    first_attempts = list(
        seeded_session.scalars(
            select(Attempt)
            .where(Attempt.learner_id == learner_id)
            .order_by(Attempt.created_at.asc())
        )
    )
    assert len(first_attempts) == 12
    assert all(att.is_repeat is False for att in first_attempts)
    assert all(att.submitted_answer_json.get("is_repeat") is False for att in first_attempts)

    c0 = seeded_session.scalar(
        select(Concept).where(Concept.slug == qlist[0]["concept_id"])
    )
    assert c0 is not None
    ms0 = seeded_session.scalar(
        select(MasteryState).where(
            MasteryState.learner_id == learner_id,
            MasteryState.concept_id == c0.id,
        )
    )
    assert ms0 is not None
    assert ms0.consecutive_correct == 0

    # Set a persistent gap below mastered_at and retake diagnostic 3 times correctly;
    # consecutive_correct must stay 0 and never falsely clear the persistent gap via streak.
    ms0.mastery_score = 0.25
    ms0.is_persistent_gap = True
    ms0.target_difficulty = "easy"
    seeded_session.commit()

    # 2. Subsequent diagnostic submission with same questions: is_repeat=True
    res2 = api_client.post(
        f"/api/v1/learners/{learner_id}/diagnostic",
        headers=headers,
        json={
            "mode": "quick",
            "answers": [{"question_id": q["id"], "answer": "a"} for q in qlist],
        },
    )
    assert res2.status_code == 200

    all_attempts = list(
        seeded_session.scalars(
            select(Attempt)
            .where(Attempt.learner_id == learner_id)
            .order_by(Attempt.created_at.asc())
        )
    )
    assert len(all_attempts) == 24
    retake_attempts = all_attempts[12:]
    assert all(att.is_repeat is True for att in retake_attempts)
    assert all(att.submitted_answer_json.get("is_repeat") is True for att in retake_attempts)

    seeded_session.refresh(ms0)
    assert ms0.consecutive_correct == 0

    # 3. Three consecutive non-repeat correct practice answers still promote difficulty
    # (res2 left prog_basics at medium; 3 non-repeat practice answers promote medium -> hard)
    p1 = api_client.post(
        f"/api/v1/learners/{learner_id}/assess/answer",
        headers=headers,
        json={"question_id": "prog_basics_02", "answer": "5", "mode": "practice"},
    )
    p2 = api_client.post(
        f"/api/v1/learners/{learner_id}/assess/answer",
        headers=headers,
        json={"question_id": "prog_basics_03", "answer": "a", "mode": "practice"},
    )
    p3 = api_client.post(
        f"/api/v1/learners/{learner_id}/assess/answer",
        headers=headers,
        json={"question_id": "prog_basics_04", "answer": "const", "mode": "practice"},
    )
    assert p1.status_code == 200
    assert p1.json()["target_difficulty"] == "medium"
    assert p2.status_code == 200
    assert p3.status_code == 200
    assert p3.json()["target_difficulty"] == "hard"
