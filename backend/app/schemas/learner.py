"""Pydantic v2 schemas for learner creation and profile responses."""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class LearnerCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    email: str = Field(min_length=3, max_length=255)
    course_slug: str = Field(default="ds", pattern=r"^[a-z][a-z0-9_]*$")
    target_date: date | None = None

    @field_validator("target_date")
    @classmethod
    def reject_past_target_date(cls, value: date | None) -> date | None:
        if value is not None and value < date.today():
            raise ValueError("target_date cannot be before today.")
        return value


class LearnerCreateResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    learner_id: str
    name: str
    course_slug: str
    target_date: date | None = None

    @field_validator("target_date")
    @classmethod
    def reject_past_target_date(cls, value: date | None) -> date | None:
        if value is not None and value < date.today():
            raise ValueError("target_date cannot be before today.")
        return value
    session_token: str


class ConceptMasterySummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mastery_score: float
    status: Literal["unseen", "inferred", "observed"]
    target_difficulty: Literal["easy", "medium", "hard"]
    is_persistent_gap: bool
    recent_misses_last_5: int
    attempt_count: int


class ProfileSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")

    observed_count: int
    inferred_count: int
    mastered_count: int
    persistent_gap_count: int


class COReadinessItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str
    observed_mean: float | None
    observed_count: int
    total_count: int


class LearnerProfileResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    learner_id: str
    name: str
    course_slug: str
    concepts: dict[str, ConceptMasterySummary]
    summary: ProfileSummary
    co_readiness: list[COReadinessItem]
