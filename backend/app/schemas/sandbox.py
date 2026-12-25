"""Pydantic v2 schemas for Sandbox presets, stateless grading, replay, and simulation."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.course import PublicQuestionSchema


class BKTOverridesSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    p_init: float | None = Field(default=None, ge=0.01, le=0.99)
    p_transit: float | None = Field(default=None, ge=0.0, le=1.0)
    p_guess: float | None = Field(default=None, ge=0.0, le=0.49)
    p_slip: float | None = Field(default=None, ge=0.0, le=0.49)
    weak_below: float | None = Field(default=None, ge=0.1, le=0.9)
    mastered_at: float | None = Field(default=None, ge=0.5, le=0.99)


class SandboxPresetItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    label: str
    description: str
    true_mastery: dict[str, float]


class SandboxPresetsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    presets: list[SandboxPresetItem]


class SandboxQuestionsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    concept_slugs: list[str] = Field(min_length=1)
    limit_per_concept: int = Field(default=2, ge=1, le=6)


class SandboxQuestionsResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    questions: list[PublicQuestionSchema]


class SandboxGradeAnswerItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: str = Field(min_length=1, max_length=128)
    answer: str | None = None
    skipped: bool = False


class SandboxGradeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answers: list[SandboxGradeAnswerItem] = Field(min_length=1)
    bkt_overrides: BKTOverridesSchema = Field(default_factory=BKTOverridesSchema)


class SandboxGradeResultItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: str
    concept_id: str
    difficulty: Literal["easy", "medium", "hard"]
    is_correct: bool
    skipped: bool
    solution_explanation: str


class SandboxGradeResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    results: list[SandboxGradeResultItem]
    trace: dict[str, object]
    dag_summary: dict[str, object]


class SandboxReplayAttemptItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    learner_id: str | None = Field(default=None, min_length=1, max_length=120)
    concept_id: str = Field(pattern=r"^[a-z][a-z0-9_]*$")
    difficulty: Literal["easy", "medium", "hard"]
    is_correct: bool
    skipped: bool = False
    mode: Literal["diagnostic_quick", "diagnostic_full", "practice", "reassess"] = "practice"
    timestamp: str | None = Field(default=None, max_length=64)


class SandboxReplayRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    course_slug: str = Field(default="ds", pattern=r"^[a-z][a-z0-9_]*$")
    bkt_overrides: BKTOverridesSchema = Field(default_factory=BKTOverridesSchema)
    attempts: list[SandboxReplayAttemptItem] = Field(min_length=1, max_length=5000)


class SandboxSimulateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    course_slug: str = Field(default="ds", pattern=r"^[a-z][a-z0-9_]*$")
    true_mastery: dict[str, float]
    attempts_per_concept: int = Field(default=3, ge=1, le=20)
    bkt_overrides: BKTOverridesSchema = Field(default_factory=BKTOverridesSchema)
    seed: int = 42
