"""Shared types and provider protocol for optional rationale phrasing."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Protocol


@dataclass(frozen=True)
class RationaleFacts:
    concept_id: str
    concept_title: str
    mastery_pct: int
    recent_correct: int
    recent_total: int
    weak_prereqs: tuple[str, ...]
    co_ids: tuple[str, ...]
    is_persistent_gap: bool


@dataclass(frozen=True)
class RationaleResult:
    text: str
    source: Literal["template", "llm"]
    cached: bool = False
    fallback_reason: str | None = None


class LLMProviderClient(Protocol):
    def rewrite(self, prompt: str, *, timeout_seconds: float) -> str:
        """Return a 1 to 2 sentence phrasing rewrite for the prompt."""
        ...
