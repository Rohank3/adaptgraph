"""Environment-driven settings for AdaptGraph."""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "AdaptGraph API"
    app_version: str = "0.1.0"
    database_url: str = "sqlite:///./adaptgraph_dev.db"

    llm_provider: Literal["none", "gemini", "openai"] = "none"
    llm_api_key: str = ""
    llm_model: str = ""
    llm_timeout_seconds: float = Field(default=5.0, gt=0.1, le=30.0)

    cors_origins: str = "http://localhost:5173,http://localhost:8080"
    mastery_threshold: float = Field(default=0.60, ge=0.1, le=0.9)
    mastered_threshold: float = Field(default=0.80, ge=0.5, le=0.99)

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
