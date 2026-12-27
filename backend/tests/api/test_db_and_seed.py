"""Database model, constraint, Alembic migration, and DS seed loader tests."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from alembic.config import Config
from sqlalchemy import create_engine, event, func, inspect, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from alembic import command
from app.db.base import Base
from app.db.seed import DEFAULT_PACK_DIR, SeedValidationError, load_course_pack
from app.db.session import create_engine_for_url
from app.models import (
    Attempt,
    Concept,
    Course,
    CourseOutcome,
    Learner,
    MasteryState,
    Prerequisite,
    Question,
    Recommendation,
)
from tests.api.conftest import build_pack_with_questions

BACKEND_DIR = Path(__file__).resolve().parents[2]
ALEMBIC_INI = BACKEND_DIR / "alembic" / "alembic.ini"

REQUIRED_TABLES = {
    "courses",
    "course_outcomes",
    "concepts",
    "prerequisites",
    "questions",
    "learners",
    "attempts",
    "mastery_state",
    "recommendations",
    "sandbox_runs",
}


def test_alembic_upgrade_downgrade_and_tables_exist(tmp_path: Path) -> None:
    db_path = tmp_path / "alembic_check.db"
    cfg = Config(str(ALEMBIC_INI))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", f"sqlite:///{db_path}")

    command.upgrade(cfg, "head")
    engine = create_engine(f"sqlite:///{db_path}")
    inspector = inspect(engine)
    assert REQUIRED_TABLES.issubset(set(inspector.get_table_names()))
    engine.dispose()

    command.downgrade(cfg, "base")
    engine = create_engine(f"sqlite:///{db_path}")
    inspector = inspect(engine)
    assert set(inspector.get_table_names()) == {"alembic_version"}
    engine.dispose()

    command.upgrade(cfg, "head")


def test_alembic_upgrade_with_seeded_fk_rows_succeeds_and_passes_fk_check(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "seeded_migration.db"
    db_url = f"sqlite:///{db_path}"
    cfg = Config(str(ALEMBIC_INI))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    # 1. Upgrade to initial schema revision before batch-rebuild migration
    command.upgrade(cfg, "f4053234408e")

    # 2. Seed representative rows across course, concept, question, learner, and attempt tables
    pack_dir = build_pack_with_questions(tmp_path)
    app_engine = create_engine_for_url(db_url)
    with Session(app_engine) as session:
        summary = load_course_pack(session, pack_dir=pack_dir)
        course = session.scalar(select(Course).where(Course.slug == "ds"))
        assert course is not None
        concept = session.scalar(
            select(Concept).where(
                Concept.course_id == course.id, Concept.slug == "prog_basics"
            )
        )
        assert concept is not None
        question = session.scalar(
            select(Question).where(Question.concept_id == concept.id)
        )
        assert question is not None

        learner = Learner(
            name="Migration Tester",
            email="mig@example.edu",
            course_id=course.id,
            session_token_hash="d" * 64,
        )
        session.add(learner)
        session.flush()

        attempt = Attempt(
            learner_id=learner.id,
            question_id=question.id,
            concept_id=concept.id,
            mode="practice",
            submitted_answer_json={"answer": "a", "skipped": False, "is_repeat": False},
            is_correct=True,
            skipped=False,
            is_repeat=False,
            difficulty="easy",
            bkt_before=0.30,
            bkt_after=0.65,
        )
        session.add(attempt)
        session.add(
            MasteryState(
                learner_id=learner.id,
                concept_id=concept.id,
                mastery_score=0.65,
                status="observed",
                target_difficulty="medium",
                consecutive_correct=1,
                consecutive_wrong=0,
                is_persistent_gap=False,
                recent_misses_last_5=0,
                attempt_count=1,
            )
        )
        session.add(
            Recommendation(
                learner_id=learner.id,
                ranked_concepts_json={"status": "active", "items": []},
                rationale_text="Continue with loops_iteration.",
                rationale_source="template",
                facts_json={},
            )
        )
        session.commit()
    app_engine.dispose()

    # 3. Upgrade seeded database through batch rebuilds (00df2f355069) to head
    command.upgrade(cfg, "head")

    # 4. Verify seeded data survived and PRAGMA foreign_key_check is clean
    verify_engine = create_engine_for_url(db_url)
    with verify_engine.connect() as conn:
        fk_enabled = conn.execute(text("PRAGMA foreign_keys")).scalar()
        assert fk_enabled == 1
        violations = conn.execute(text("PRAGMA foreign_key_check")).fetchall()
        assert violations == []

    with Session(verify_engine) as session:
        assert session.scalar(select(func.count(Course.id))) == 1
        assert session.scalar(select(func.count(Concept.id))) == summary.concepts_count
        assert session.scalar(select(func.count(Prerequisite.concept_id))) == summary.edges_count
        assert session.scalar(select(func.count(Question.id))) == summary.questions_count
        assert session.scalar(select(func.count(Learner.id))) == 1
        assert session.scalar(select(func.count(Attempt.id))) == 1
        assert session.scalar(select(func.count(MasteryState.learner_id))) == 1
        assert session.scalar(select(func.count(Recommendation.id))) == 1
    verify_engine.dispose()


def test_ds_seed_loader_is_idempotent(tmp_path: Path) -> None:
    db_path = tmp_path / "seed_idempotent.db"
    engine = create_engine(f"sqlite:///{db_path}")
    Base.metadata.create_all(engine)

    with Session(engine) as session:
        first = load_course_pack(session, pack_dir=DEFAULT_PACK_DIR)
        assert first.course_slug == "ds"
        assert first.outcomes_count == 6
        assert first.concepts_count == 20
        assert first.edges_count == 34

        second = load_course_pack(session, pack_dir=DEFAULT_PACK_DIR)
        assert second == first

        assert session.scalar(select(func.count(Course.id))) == 1
        assert session.scalar(select(func.count(CourseOutcome.id))) == 6
        assert session.scalar(select(func.count(Concept.id))) == 20
        assert session.scalar(select(func.count(Prerequisite.concept_id))) == 34

    engine.dispose()


def test_seed_loader_with_questions_and_invalid_dag(tmp_path: Path) -> None:
    pack_dir = build_pack_with_questions(tmp_path)
    db_path = tmp_path / "seed_questions.db"
    engine = create_engine(f"sqlite:///{db_path}")
    Base.metadata.create_all(engine)

    with Session(engine) as session:
        summary = load_course_pack(session, pack_dir=pack_dir)
        assert summary.questions_count == 42
        # Re-run must not duplicate questions
        load_course_pack(session, pack_dir=pack_dir)
        assert session.scalar(select(func.count(Question.id))) == 42

        # Corrupt edges.json with a cycle -> must raise SeedValidationError
        edges_path = pack_dir / "edges.json"
        edges = json.loads(edges_path.read_text(encoding="utf-8"))
        edges.append({"prereq_id": "avl_balanced_trees", "concept_id": "prog_basics"})
        edges_path.write_text(json.dumps(edges), encoding="utf-8")

        with pytest.raises(SeedValidationError, match="cycle"):
            load_course_pack(session, pack_dir=pack_dir)

    engine.dispose()


def test_duplicate_emails_allowed_and_attempts_append_only(tmp_path: Path) -> None:
    db_path = tmp_path / "constraints.db"
    engine = create_engine(f"sqlite:///{db_path}")

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn: object, _rec: object) -> None:
        cur = dbapi_conn.cursor()  # type: ignore[attr-defined]
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(engine)
    pack_dir = build_pack_with_questions(tmp_path)

    with Session(engine) as session:
        load_course_pack(session, pack_dir=pack_dir)
        course = session.scalar(select(Course).where(Course.slug == "ds"))
        assert course is not None
        concept = session.scalar(
            select(Concept).where(
                Concept.course_id == course.id, Concept.slug == "prog_basics"
            )
        )
        assert concept is not None
        question = session.scalar(
            select(Question).where(Question.concept_id == concept.id)
        )
        assert question is not None

        # Self-loop prerequisite constraint fails
        session.add(Prerequisite(concept_id=concept.id, prereq_id=concept.id))
        with pytest.raises(IntegrityError):
            session.flush()
        session.rollback()

        # Duplicate emails are allowed
        l1 = Learner(
            name="Student One",
            email="shared@example.edu",
            course_id=course.id,
            session_token_hash="a" * 64,
        )
        l2 = Learner(
            name="Student Two",
            email="shared@example.edu",
            course_id=course.id,
            session_token_hash="b" * 64,
        )
        session.add_all([l1, l2])
        session.flush()

        # Append-only Attempt guard forbids update and delete
        att = Attempt(
            learner_id=l1.id,
            question_id=question.id,
            concept_id=concept.id,
            mode="practice",
            submitted_answer_json={"answer": "a"},
            is_correct=True,
            skipped=False,
            is_repeat=False,
            difficulty="easy",
            bkt_before=0.30,
            bkt_after=0.65,
        )
        session.add(att)
        session.commit()

        att.is_correct = False
        with pytest.raises(ValueError, match="append-only"):
            session.flush()
        session.rollback()

        session.delete(att)
        with pytest.raises(ValueError, match="append-only"):
            session.flush()
        session.rollback()

        # Deleting a learner with attempts is restricted at both ORM and DB levels
        with pytest.raises(IntegrityError):
            session.execute(
                text("DELETE FROM learners WHERE id = :lid"), {"lid": l1.id}
            )
            session.flush()
        session.rollback()

        # A learner without attempts can be deleted
        session.delete(l2)
        session.commit()

    engine.dispose()


def test_composite_fks_enforce_cross_course_and_attempt_concept_integrity(
    tmp_path: Path,
) -> None:
    db_path = tmp_path / "composite_fk.db"
    engine = create_engine(f"sqlite:///{db_path}")

    @event.listens_for(engine, "connect")
    def _fk_on(dbapi_conn: object, _rec: object) -> None:
        cur = dbapi_conn.cursor()  # type: ignore[attr-defined]
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    Base.metadata.create_all(engine)
    pack_dir = build_pack_with_questions(tmp_path)

    with Session(engine) as session:
        load_course_pack(session, pack_dir=pack_dir)
        ds_course = session.scalar(select(Course).where(Course.slug == "ds"))
        assert ds_course is not None

        other_course = Course(
            slug="os",
            title="Operating Systems",
            version="1.0.0",
            description="OS course for cross-course integrity test.",
            config_json=ds_course.config_json,
        )
        session.add(other_course)
        session.flush()

        ds_concept = session.scalar(
            select(Concept).where(
                Concept.course_id == ds_course.id, Concept.slug == "prog_basics"
            )
        )
        other_concept = Concept(
            course_id=other_course.id,
            slug="processes",
            title="Processes",
            description="OS processes and scheduling.",
            tier=0,
            co_ids_json=["CO1"],
        )
        session.add(other_concept)
        session.flush()
        assert ds_concept is not None

        # Question referencing other_course with ds_concept must fail
        bad_q = Question(
            id="cross_course_01",
            course_id=other_course.id,
            concept_id=ds_concept.id,
            difficulty="easy",
            format="mcq",
            prompt="Cross-course question should be rejected by composite FK.",
            options_json=[{"id": "a", "text": "A"}, {"id": "b", "text": "B"}],
            answer_key_json={"correct_option_id": "a"},
            solution_explanation="Should fail.",
            co_ids_json=["CO1"],
            tags_json=[],
        )
        session.add(bad_q)
        with pytest.raises(IntegrityError):
            session.flush()
        session.rollback()

        # Attempt referencing a question from ds_concept with a different concept_id must fail
        learner = Learner(
            name="Integrity Tester",
            email="int@example.edu",
            course_id=ds_course.id,
            session_token_hash="c" * 64,
        )
        session.add(learner)
        session.flush()

        ds_q = session.scalar(
            select(Question).where(Question.concept_id == ds_concept.id)
        )
        ds_other_concept = session.scalar(
            select(Concept).where(
                Concept.course_id == ds_course.id, Concept.slug == "loops_iteration"
            )
        )
        assert ds_q is not None and ds_other_concept is not None

        bad_attempt = Attempt(
            learner_id=learner.id,
            question_id=ds_q.id,
            concept_id=ds_other_concept.id,
            mode="practice",
            submitted_answer_json={"answer": "a"},
            is_correct=True,
            skipped=False,
            is_repeat=False,
            difficulty="easy",
            bkt_before=0.30,
            bkt_after=0.60,
        )
        session.add(bad_attempt)
        with pytest.raises(IntegrityError):
            session.flush()
        session.rollback()

    engine.dispose()


def test_seed_rejects_mismatched_question_filename(tmp_path: Path) -> None:
    pack_dir = build_pack_with_questions(tmp_path)
    qfile = pack_dir / "questions" / "prog_basics.json"
    bad_file = pack_dir / "questions" / "wrong_name.json"
    bad_file.write_text(qfile.read_text(encoding="utf-8"), encoding="utf-8")
    qfile.unlink()

    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        with pytest.raises(SeedValidationError, match="filename stem 'wrong_name'"):
            load_course_pack(session, pack_dir=pack_dir)
    engine.dispose()
