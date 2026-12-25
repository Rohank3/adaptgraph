"""Tests for FastAPI health endpoint and optional LLM phrasing adapter."""

from __future__ import annotations

import json

import httpx
import pytest
from fastapi.testclient import TestClient

from app.llm import LLMService, RationaleFacts
from app.llm.providers import GeminiPhrasingClient, OpenAIPhrasingClient
from app.main import app


class FakeClient:
    def __init__(self, response: str | Exception) -> None:
        self.response = response
        self.calls = 0

    def rewrite(self, prompt: str, *, timeout_seconds: float) -> str:
        self.calls += 1
        if isinstance(self.response, Exception):
            raise self.response
        return self.response


def _sample_facts() -> RationaleFacts:
    return RationaleFacts(
        concept_id="arrays_indexing",
        concept_title="Arrays and Indexing",
        mastery_pct=31,
        recent_correct=1,
        recent_total=4,
        weak_prereqs=("prog_basics",),
        co_ids=("CO1", "CO2"),
        is_persistent_gap=True,
    )


def test_health_endpoint_defaults_to_none_llm() -> None:
    client = TestClient(app)
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["llm_provider"] == "none"
    assert body["database"] in {"sqlite", "postgres", "configured"}


def test_llm_none_returns_template_verbatim() -> None:
    svc = LLMService(provider="none")
    template = "Arrays and Indexing sits at 31% mastery (1/4 recent attempts correct)."
    result = svc.phrase(_sample_facts(), template)
    assert result.source == "template"
    assert result.text == template


def test_llm_caches_valid_rewrite_preserving_numbers() -> None:
    fake = FakeClient("Your Arrays and Indexing mastery is 31% (1/4 recent). Review basics next.")
    svc = LLMService(provider="gemini", client=fake)
    template = "Arrays and Indexing sits at 31% mastery (1/4 recent attempts correct)."

    first = svc.phrase(_sample_facts(), template)
    second = svc.phrase(_sample_facts(), template)

    assert first.source == "llm"
    assert first.cached is False
    assert second.source == "llm"
    assert second.cached is True
    assert fake.calls == 1


def test_llm_falls_back_when_provider_errors() -> None:
    fake = FakeClient(RuntimeError("network timeout"))
    svc = LLMService(provider="openai", client=fake)
    template = "Arrays and Indexing sits at 31% mastery (1/4 recent attempts correct)."

    result = svc.phrase(_sample_facts(), template)
    assert result.source == "template"
    assert result.text == template
    assert result.fallback_reason == "provider_error:RuntimeError"


def test_llm_falls_back_when_numbers_drift() -> None:
    fake = FakeClient("Great progress! You are almost mastered at 75%.")
    svc = LLMService(provider="gemini", client=fake)
    template = "Arrays and Indexing sits at 31% mastery (1/4 recent attempts correct)."

    result = svc.phrase(_sample_facts(), template)
    assert result.source == "template"
    assert result.text == template
    assert result.fallback_reason == "numeric_fact_mismatch"


def test_gemini_client_parses_response_and_sends_key_and_payload() -> None:
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"text": "  Arrays mastery is 31% (1/4 recent). Review basics.  "}
                            ]
                        }
                    }
                ]
            },
        )

    client = GeminiPhrasingClient(
        api_key="test-gemini-key",
        model="gemini-2.0-flash",
        transport=httpx.MockTransport(handler),
    )
    text = client.rewrite("Prompt text", timeout_seconds=2.5)
    assert text == "Arrays mastery is 31% (1/4 recent). Review basics."
    assert "generativelanguage.googleapis.com" in str(seen["url"])
    assert "key=test-gemini-key" in str(seen["url"])
    assert seen["body"] == {
        "contents": [{"parts": [{"text": "Prompt text"}]}],
        "generationConfig": {"temperature": 0.2, "maxOutputTokens": 160},
    }


def test_gemini_client_raises_on_empty_candidates_and_http_error() -> None:
    empty_client = GeminiPhrasingClient(
        api_key="test-gemini-key",
        transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"candidates": []})),
    )
    with pytest.raises(ValueError, match="Empty Gemini phrasing response"):
        empty_client.rewrite("Prompt", timeout_seconds=2.0)

    error_client = GeminiPhrasingClient(
        api_key="test-gemini-key",
        transport=httpx.MockTransport(lambda req: httpx.Response(503, json={"error": "busy"})),
    )
    with pytest.raises(httpx.HTTPStatusError):
        error_client.rewrite("Prompt", timeout_seconds=2.0)


def test_openai_client_parses_response_and_falls_back_via_service() -> None:
    seen: dict[str, object] = {}

    def ok_handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers.get("authorization")
        seen["body"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "choices": [
                    {"message": {"content": "Arrays sits at 31% (1/4 recent). Review basics."}}
                ]
            },
        )

    client = OpenAIPhrasingClient(
        api_key="test-openai-key",
        model="gpt-4o-mini",
        transport=httpx.MockTransport(ok_handler),
    )
    text = client.rewrite("Prompt text", timeout_seconds=2.5)
    assert text == "Arrays sits at 31% (1/4 recent). Review basics."
    assert seen["url"] == "https://api.openai.com/v1/chat/completions"
    assert seen["auth"] == "Bearer test-openai-key"
    assert isinstance(seen["body"], dict)
    assert seen["body"]["model"] == "gpt-4o-mini"

    err_client = OpenAIPhrasingClient(
        api_key="test-openai-key",
        transport=httpx.MockTransport(lambda req: httpx.Response(500, text="server error")),
    )
    svc = LLMService(provider="openai", client=err_client)
    template = "Arrays and Indexing sits at 31% mastery (1/4 recent attempts correct)."
    result = svc.phrase(_sample_facts(), template)
    assert result.source == "template"
    assert result.text == template
    assert result.fallback_reason == "provider_error:HTTPStatusError"


def test_openai_client_raises_on_empty_choices() -> None:
    client = OpenAIPhrasingClient(
        api_key="test-openai-key",
        transport=httpx.MockTransport(lambda req: httpx.Response(200, json={"choices": []})),
    )
    with pytest.raises(ValueError, match="Empty OpenAI phrasing response"):
        client.rewrite("Prompt", timeout_seconds=2.0)


def test_app_mounts_all_v1_routers_without_duplicate_prefix() -> None:
    paths = set(app.openapi()["paths"].keys())
    assert not any(path.startswith("/api/v1/api/v1") for path in paths)
    expected = {
        "/api/v1/health",
        "/api/v1/courses/{slug}",
        "/api/v1/courses/{slug}/graph",
        "/api/v1/learners",
        "/api/v1/learners/{learner_id}/profile",
        "/api/v1/learners/{learner_id}/diagnostic",
        "/api/v1/learners/{learner_id}/practice/next",
        "/api/v1/learners/{learner_id}/assess/answer",
        "/api/v1/learners/{learner_id}/learnpath",
        "/api/v1/learners/{learner_id}/progress",
        "/api/v1/sandbox/presets",
        "/api/v1/sandbox/questions",
        "/api/v1/sandbox/grade",
        "/api/v1/sandbox/replay",
        "/api/v1/sandbox/simulate",
    }
    assert expected.issubset(paths)

    client = TestClient(app)
    res = client.get("/api/v1/sandbox/presets")
    assert res.status_code == 200
