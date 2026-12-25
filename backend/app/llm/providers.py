"""HTTP provider clients for optional Gemini and OpenAI phrasing."""

from __future__ import annotations

import httpx


class GeminiPhrasingClient:
    """Calls Gemini generateContent REST API using an explicit runtime key."""

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-2.0-flash",
        *,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self._model = model or "gemini-2.0-flash"
        self._transport = transport

    def rewrite(self, prompt: str, *, timeout_seconds: float) -> str:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self._model}:generateContent"
        )
        payload = {
            "contents": [{"parts": [{"text": prompt}]}],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 160},
        }
        with httpx.Client(timeout=timeout_seconds, transport=self._transport) as client:
            response = client.post(url, params={"key": self._api_key}, json=payload)
            response.raise_for_status()
            data = response.json()
        candidates = data.get("candidates") or []
        parts = candidates[0]["content"]["parts"] if candidates else []
        text = str(parts[0].get("text", "")).strip() if parts else ""
        if not text:
            raise ValueError("Empty Gemini phrasing response")
        return text


class OpenAIPhrasingClient:
    """Calls OpenAI chat completions REST API using an explicit runtime key."""

    def __init__(
        self,
        api_key: str,
        model: str = "gpt-4o-mini",
        *,
        transport: httpx.BaseTransport | None = None,
    ) -> None:
        self._api_key = api_key
        self._model = model or "gpt-4o-mini"
        self._transport = transport

    def rewrite(self, prompt: str, *, timeout_seconds: float) -> str:
        url = "https://api.openai.com/v1/chat/completions"
        headers = {"Authorization": f"Bearer {self._api_key}"}
        payload = {
            "model": self._model,
            "temperature": 0.2,
            "max_tokens": 160,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "Rewrite the provided learning recommendation concisely. "
                        "Preserve every number verbatim."
                    ),
                },
                {"role": "user", "content": prompt},
            ],
        }
        with httpx.Client(timeout=timeout_seconds, transport=self._transport) as client:
            response = client.post(url, headers=headers, json=payload)
            response.raise_for_status()
            data = response.json()
        choices = data.get("choices") or []
        text = str(choices[0]["message"]["content"]).strip() if choices else ""
        if not text:
            raise ValueError("Empty OpenAI phrasing response")
        return text
