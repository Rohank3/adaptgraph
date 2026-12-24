"""Optional LLM phrasing adapter package (defaults to deterministic template)."""

from app.llm.base import LLMProviderClient, RationaleFacts, RationaleResult
from app.llm.service import LLMService

__all__ = ["LLMProviderClient", "LLMService", "RationaleFacts", "RationaleResult"]
