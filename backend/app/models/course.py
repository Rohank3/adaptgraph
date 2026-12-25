"""SQLAlchemy 2.0 models for courses, outcomes, concepts, prerequisites, and questions."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.learner import Attempt, Learner, MasteryState


def utc_now() -> datetime:
    return datetime.now(UTC)


class Course(Base):
    __tablename__ = "courses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    version: Mapped[str] = mapped_column(String(32), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    default_code_language: Mapped[str | None] = mapped_column(String(16), nullable=True)
    config_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utc_now
    )

    outcomes: Mapped[list[CourseOutcome]] = relationship(
        back_populates="course", cascade="all, delete-orphan"
    )
    concepts: Mapped[list[Concept]] = relationship(
        back_populates="course", cascade="all, delete-orphan"
    )
    questions: Mapped[list[Question]] = relationship(
        back_populates="course",
        foreign_keys="Question.course_id",
        cascade="all, delete-orphan",
    )
    learners: Mapped[list[Learner]] = relationship(back_populates="course")


class CourseOutcome(Base):
    __tablename__ = "course_outcomes"
    __table_args__ = (
        UniqueConstraint("course_id", "code", name="uq_course_outcomes_course_code"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    code: Mapped[str] = mapped_column(String(16), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)

    course: Mapped[Course] = relationship(back_populates="outcomes")


class Concept(Base):
    __tablename__ = "concepts"
    __table_args__ = (
        UniqueConstraint("course_id", "slug", name="uq_concepts_course_slug"),
        UniqueConstraint("id", "course_id", name="uq_concepts_id_course"),
        Index("ix_concepts_course_tier", "course_id", "tier"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    slug: Mapped[str] = mapped_column(String(128), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    tier: Mapped[int] = mapped_column(Integer, nullable=False)
    study_note_md: Mapped[str | None] = mapped_column(Text, nullable=True)
    co_ids_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)

    course: Mapped[Course] = relationship(back_populates="concepts")
    questions: Mapped[list[Question]] = relationship(
        back_populates="concept",
        foreign_keys="Question.concept_id",
        cascade="all, delete-orphan",
    )
    prereq_links: Mapped[list[Prerequisite]] = relationship(
        foreign_keys="Prerequisite.concept_id",
        back_populates="concept",
        cascade="all, delete-orphan",
    )
    dependent_links: Mapped[list[Prerequisite]] = relationship(
        foreign_keys="Prerequisite.prereq_id",
        back_populates="prereq",
        cascade="all, delete-orphan",
    )
    attempts: Mapped[list[Attempt]] = relationship(
        back_populates="concept", foreign_keys="Attempt.concept_id"
    )
    mastery_states: Mapped[list[MasteryState]] = relationship(back_populates="concept")


class Prerequisite(Base):
    __tablename__ = "prerequisites"
    __table_args__ = (
        CheckConstraint("concept_id != prereq_id", name="no_self_loop"),
    )

    concept_id: Mapped[int] = mapped_column(
        ForeignKey("concepts.id", ondelete="CASCADE"), primary_key=True
    )
    prereq_id: Mapped[int] = mapped_column(
        ForeignKey("concepts.id", ondelete="CASCADE"), primary_key=True
    )

    concept: Mapped[Concept] = relationship(
        foreign_keys=[concept_id], back_populates="prereq_links"
    )
    prereq: Mapped[Concept] = relationship(
        foreign_keys=[prereq_id], back_populates="dependent_links"
    )


class Question(Base):
    __tablename__ = "questions"
    __table_args__ = (
        UniqueConstraint("id", "concept_id", name="uq_questions_id_concept"),
        ForeignKeyConstraint(
            ["concept_id", "course_id"],
            ["concepts.id", "concepts.course_id"],
            name="fk_questions_concept_course",
            ondelete="CASCADE",
        ),
        Index("ix_questions_concept_difficulty", "concept_id", "difficulty"),
    )

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"), nullable=False, index=True
    )
    concept_id: Mapped[int] = mapped_column(
        ForeignKey("concepts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    difficulty: Mapped[str] = mapped_column(String(16), nullable=False)
    format: Mapped[str] = mapped_column(String(32), nullable=False)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    code_snippet: Mapped[str | None] = mapped_column(Text, nullable=True)
    code_language: Mapped[str | None] = mapped_column(String(16), nullable=True)
    options_json: Mapped[list[dict[str, str]] | None] = mapped_column(JSON, nullable=True)
    answer_key_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    solution_explanation: Mapped[str] = mapped_column(Text, nullable=False)
    co_ids_json: Mapped[list[str]] = mapped_column(JSON, nullable=False)
    tags_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)

    course: Mapped[Course] = relationship(
        back_populates="questions",
        foreign_keys=[course_id],
        overlaps="concept,questions",
    )
    concept: Mapped[Concept] = relationship(
        back_populates="questions",
        foreign_keys=[concept_id],
        overlaps="course,questions",
    )
    attempts: Mapped[list[Attempt]] = relationship(
        back_populates="question", foreign_keys="Attempt.question_id"
    )
