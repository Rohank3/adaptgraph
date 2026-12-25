"""SQLAlchemy 2.0 models for learners, append-only attempts, mastery, and sandbox runs."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    event,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base
from app.models.course import utc_now

if TYPE_CHECKING:
    from app.models.course import Concept, Course, Question


def _new_uuid() -> str:
    return str(uuid.uuid4())


class Learner(Base):
    __tablename__ = "learners"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    # Non-unique email by design (ADR-007): multiple learners may share an email.
    email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    target_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    session_token_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )

    course: Mapped[Course] = relationship(back_populates="learners")
    attempts: Mapped[list[Attempt]] = relationship(back_populates="learner")
    mastery_states: Mapped[list[MasteryState]] = relationship(
        back_populates="learner", cascade="all, delete-orphan"
    )
    recommendations: Mapped[list[Recommendation]] = relationship(
        back_populates="learner", cascade="all, delete-orphan"
    )


class Attempt(Base):
    """Append-only log of learner question attempts."""

    __tablename__ = "attempts"
    __table_args__ = (
        ForeignKeyConstraint(
            ["question_id", "concept_id"],
            ["questions.id", "questions.concept_id"],
            name="fk_attempts_question_concept",
            ondelete="RESTRICT",
        ),
        Index("ix_attempts_learner_concept_created", "learner_id", "concept_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    learner_id: Mapped[str] = mapped_column(
        ForeignKey("learners.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    question_id: Mapped[str] = mapped_column(
        ForeignKey("questions.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    concept_id: Mapped[int] = mapped_column(
        ForeignKey("concepts.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    mode: Mapped[str] = mapped_column(String(32), nullable=False)
    submitted_answer_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    is_correct: Mapped[bool] = mapped_column(Boolean, nullable=False)
    skipped: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_repeat: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    difficulty: Mapped[str] = mapped_column(String(16), nullable=False)
    bkt_before: Mapped[float] = mapped_column(Float, nullable=False)
    bkt_after: Mapped[float] = mapped_column(Float, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, index=True
    )

    learner: Mapped[Learner] = relationship(back_populates="attempts")
    question: Mapped[Question] = relationship(
        back_populates="attempts",
        foreign_keys=[question_id],
        overlaps="concept,attempts",
    )
    concept: Mapped[Concept] = relationship(
        back_populates="attempts",
        foreign_keys=[concept_id],
        overlaps="attempts,question",
    )


@event.listens_for(Attempt, "before_update")
def _forbid_attempt_update(_mapper: Any, _connection: Any, _target: Attempt) -> None:
    raise ValueError("Attempt records are append-only and cannot be updated.")


@event.listens_for(Attempt, "before_delete")
def _forbid_attempt_delete(_mapper: Any, _connection: Any, _target: Attempt) -> None:
    raise ValueError("Attempt records are append-only and cannot be deleted.")


class MasteryState(Base):
    __tablename__ = "mastery_state"

    learner_id: Mapped[str] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), primary_key=True
    )
    concept_id: Mapped[int] = mapped_column(
        ForeignKey("concepts.id", ondelete="CASCADE"), primary_key=True
    )
    mastery_score: Mapped[float] = mapped_column(Float, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    target_difficulty: Mapped[str] = mapped_column(String(16), nullable=False)
    consecutive_correct: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    consecutive_wrong: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_persistent_gap: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    recent_misses_last_5: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    attempt_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, onupdate=utc_now
    )

    learner: Mapped[Learner] = relationship(back_populates="mastery_states")
    concept: Mapped[Concept] = relationship(back_populates="mastery_states")


class Recommendation(Base):
    __tablename__ = "recommendations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    learner_id: Mapped[str] = mapped_column(
        ForeignKey("learners.id", ondelete="CASCADE"), nullable=False, index=True
    )
    ranked_concepts_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    rationale_text: Mapped[str] = mapped_column(Text, nullable=False)
    rationale_source: Mapped[str] = mapped_column(String(16), nullable=False)
    facts_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now, index=True
    )

    learner: Mapped[Learner] = relationship(back_populates="recommendations")


class SandboxRun(Base):
    __tablename__ = "sandbox_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_new_uuid)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    params_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    summary_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )
