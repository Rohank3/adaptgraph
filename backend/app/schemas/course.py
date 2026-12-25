"""Pydantic v2 schemas for courses, DAG graphs, and public questions."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class BKTDefaultsSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    p_init: float = Field(ge=0.01, le=0.99)
    p_transit: float = Field(ge=0.0, le=1.0)
    p_guess: float = Field(ge=0.0, le=0.49)
    p_slip: float = Field(ge=0.0, le=0.49)


class ThresholdsSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    weak_below: float = Field(ge=0.1, le=0.9)
    mastered_at: float = Field(ge=0.5, le=0.99)


class CourseOutcomeSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str
    description: str


class CourseResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slug: str
    title: str
    version: str
    description: str
    bkt_defaults: BKTDefaultsSchema
    thresholds: ThresholdsSchema
    course_outcomes: list[CourseOutcomeSchema]


class GraphNodeSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    concept_id: str
    title: str
    description: str
    tier: int
    co_ids: list[str]
    study_note_md: str | None = None


class GraphEdgeSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    prereq_id: str
    concept_id: str


class CourseGraphResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    course_slug: str
    nodes: list[GraphNodeSchema]
    edges: list[GraphEdgeSchema]


class QuestionOptionSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str
    text: str


class PublicQuestionSchema(BaseModel):
    """Question representation without answer keys."""

    model_config = ConfigDict(extra="forbid")

    id: str
    concept_id: str
    difficulty: Literal["easy", "medium", "hard"]
    format: Literal["mcq", "trace_output", "complexity", "fill_blank"]
    prompt: str
    code_snippet: str | None = None
    code_language: Literal["cpp17", "c11"] | None = None
    options: list[QuestionOptionSchema] | None = None
    co_ids: list[str]
    tags: list[str]
