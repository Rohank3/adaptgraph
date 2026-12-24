"""Tests for FastAPI health endpoint and optional LLM phrasing adapter."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.llm import LLMService, RationaleFacts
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
