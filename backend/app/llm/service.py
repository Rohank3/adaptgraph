"""Caching and numeric-fact verification around optional LLM phrasing."""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict
from typing import Literal

from app.llm.base import LLMProviderClient, RationaleFacts, RationaleResult
from app.llm.providers import GeminiPhrasingClient, OpenAIPhrasingClient

MAX_LLM_OUTPUT_CHARS = 480


def build_facts_hash(facts: RationaleFacts, template_text: str) -> str:
    payload = json.dumps({"facts": asdict(facts), "template": template_text}, sort_keys=True)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def preserves_required_numbers(text: str, facts: RationaleFacts) -> bool:
    """Ensure LLM phrasing keeps the mastery percentage and attempt counts verbatim."""
    required = [f"{facts.mastery_pct}%"]
    if facts.recent_total > 0:
        required.append(f"{facts.recent_correct}/{facts.recent_total}")
    return all(token in text for token in required)


class LLMService:
    """Formats recommendations using deterministic templates with optional LLM rewrite."""

    def __init__(
        self,
        *,
        provider: Literal["none", "gemini", "openai"] = "none",
        api_key: str = "",
        model: str = "",
        timeout_seconds: float = 5.0,
        client: LLMProviderClient | None = None,
    ) -> None:
        self._provider = provider
        self._timeout_seconds = timeout_seconds
        self._cache: dict[str, str] = {}
        self._client: LLMProviderClient | None = client

        if self._client is None and provider != "none" and api_key:
            if provider == "gemini":
                self._client = GeminiPhrasingClient(api_key=api_key, model=model)
            elif provider == "openai":
                self._client = OpenAIPhrasingClient(api_key=api_key, model=model)

    def _build_prompt(self, facts: RationaleFacts, template_text: str) -> str:
        fact_json = json.dumps(asdict(facts), sort_keys=True)
        return (
            "Rewrite the recommendation below in 1 to 2 clear sentences "
            "for an engineering student. "
            f"Keep '{facts.mastery_pct}%'"
            + (
                f" and '{facts.recent_correct}/{facts.recent_total}'"
                if facts.recent_total > 0
                else ""
            )
            + " verbatim. Do not add new scores or advice outside the provided facts.\n"
            f"Facts: {fact_json}\n"
            f"Template: {template_text}"
        )

    def phrase(self, facts: RationaleFacts, template_text: str) -> RationaleResult:
        if self._provider == "none" or self._client is None:
            return RationaleResult(text=template_text, source="template")

        cache_key = build_facts_hash(facts, template_text)
        if cache_key in self._cache:
            return RationaleResult(text=self._cache[cache_key], source="llm", cached=True)

        prompt = self._build_prompt(facts, template_text)
        try:
            candidate = self._client.rewrite(prompt, timeout_seconds=self._timeout_seconds).strip()
        except Exception as exc:
            return RationaleResult(
                text=template_text,
                source="template",
                fallback_reason=f"provider_error:{type(exc).__name__}",
            )

        if not candidate or len(candidate) > MAX_LLM_OUTPUT_CHARS:
            return RationaleResult(
                text=template_text,
                source="template",
                fallback_reason="output_length_guard",
            )

        if not preserves_required_numbers(candidate, facts):
            return RationaleResult(
                text=template_text,
                source="template",
                fallback_reason="numeric_fact_mismatch",
            )

        self._cache[cache_key] = candidate
        return RationaleResult(text=candidate, source="llm", cached=False)
