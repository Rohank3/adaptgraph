"""Pydantic v2 schemas for diagnostic, practice, learnpath, and progress routes."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.course import PublicQuestionSchema
from app.schemas.learner import LearnerProfileResponse


class DownstreamGapItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    concept_id: str
    root_gaps: list[str]


class LearnpathItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    concept_id: str
    bucket: Literal[
        "observed_root_gap",
        "observed_downstream_gap",
        "inferred_weak",
        "developing",
    ]
    mastery_score: float
    status: Literal["unseen", "inferred", "observed"]
    target_difficulty: Literal["easy", "medium", "hard"]
    root_gaps: list[str]
    co_ids: list[str]
    rationale_text: str
    rationale_source: Literal["template", "llm"]


class LearnpathResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["active", "all_mastered"]
    root_gaps: list[str]
    downstream_gaps: list[DownstreamGapItem]
    items: list[LearnpathItem]


class DiagnosticStartResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["quick", "full"]
    questions: list[PublicQuestionSchema]


class DiagnosticAnswerItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: str = Field(min_length=1, max_length=128)
    answer: str | None = None
    skipped: bool = False


class DiagnosticSubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["quick", "full"]
    answers: list[DiagnosticAnswerItem] = Field(min_length=1)


class DiagnosticResultItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: str
    concept_id: str
    is_correct: bool
    skipped: bool
    solution_explanation: str
    bkt_before: float
    bkt_after: float


class DiagnosticSubmitResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile: LearnerProfileResponse
    results: list[DiagnosticResultItem]
    learnpath: LearnpathResponse


class PracticeNextResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: PublicQuestionSchema
    mode: Literal["practice", "reassess"]
    is_repeat: bool
    target_difficulty: Literal["easy", "medium", "hard"]


class AssessAnswerRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question_id: str = Field(min_length=1, max_length=128)
    answer: str | None = None
    mode: Literal["practice", "reassess"] = "practice"
    is_repeat: bool = False


class AssessAnswerResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    is_correct: bool
    solution_explanation: str
    concept_id: str
    bkt_before: float
    bkt_after: float
    target_difficulty: Literal["easy", "medium", "hard"]
    is_persistent_gap: bool
    should_revisit_prereq: bool
    learnpath: LearnpathResponse


class ProgressSeriesItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    timestamp: datetime
    concept_id: str
    bkt_after: float
    mode: Literal["diagnostic_quick", "diagnostic_full", "practice", "reassess"]
    is_correct: bool


class ProgressDeltaItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    concept_id: str
    pre_bkt: float
    latest_bkt: float
    delta: float
    attempt_count: int


class COAccuracyItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str
    correct_count: int
    total_count: int
    accuracy: float | None


class ProgressResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    series: list[ProgressSeriesItem]
    deltas: list[ProgressDeltaItem]
    co_accuracy: list[COAccuracyItem]
