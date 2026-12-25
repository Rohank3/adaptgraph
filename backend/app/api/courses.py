"""Course metadata and prerequisite DAG routes (Routes 2-3)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.api.deps import DbSession
from app.models.course import Concept, Course, CourseOutcome, Prerequisite
from app.schemas.course import (
    BKTDefaultsSchema,
    CourseGraphResponse,
    CourseOutcomeSchema,
    CourseResponse,
    GraphEdgeSchema,
    GraphNodeSchema,
    ThresholdsSchema,
)

router = APIRouter(prefix="/courses", tags=["courses"])


@router.get("/{slug}", response_model=CourseResponse)
def get_course(slug: str, db: DbSession) -> CourseResponse:
    course = db.scalar(select(Course).where(Course.slug == slug))
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Course '{slug}' not found.",
        )

    outcomes = list(
        db.scalars(
            select(CourseOutcome)
            .where(CourseOutcome.course_id == course.id)
            .order_by(CourseOutcome.code.asc())
        )
    )
    bkt_cfg = course.config_json.get("bkt_defaults", {})
    thresh_cfg = course.config_json.get("thresholds", {})

    return CourseResponse(
        slug=course.slug,
        title=course.title,
        version=course.version,
        description=course.description,
        bkt_defaults=BKTDefaultsSchema(
            p_init=float(bkt_cfg.get("p_init", 0.30)),
            p_transit=float(bkt_cfg.get("p_transit", 0.10)),
            p_guess=float(bkt_cfg.get("p_guess", 0.20)),
            p_slip=float(bkt_cfg.get("p_slip", 0.10)),
        ),
        thresholds=ThresholdsSchema(
            weak_below=float(thresh_cfg.get("weak_below", 0.60)),
            mastered_at=float(thresh_cfg.get("mastered_at", 0.80)),
        ),
        course_outcomes=[
            CourseOutcomeSchema(code=co.code, description=co.description) for co in outcomes
        ],
    )


@router.get("/{slug}/graph", response_model=CourseGraphResponse)
def get_course_graph(slug: str, db: DbSession) -> CourseGraphResponse:
    course = db.scalar(select(Course).where(Course.slug == slug))
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Course '{slug}' not found.",
        )

    concepts = list(
        db.scalars(
            select(Concept)
            .where(Concept.course_id == course.id)
            .order_by(Concept.tier.asc(), Concept.slug.asc())
        )
    )
    by_id = {c.id: c.slug for c in concepts}
    concept_ids = list(by_id.keys())

    edges: list[GraphEdgeSchema] = []
    if concept_ids:
        prereq_rows = list(
            db.scalars(
                select(Prerequisite).where(Prerequisite.concept_id.in_(concept_ids))
            )
        )
        for row in prereq_rows:
            if row.prereq_id in by_id and row.concept_id in by_id:
                edges.append(
                    GraphEdgeSchema(
                        prereq_id=by_id[row.prereq_id],
                        concept_id=by_id[row.concept_id],
                    )
                )
        edges.sort(key=lambda e: (e.prereq_id, e.concept_id))

    return CourseGraphResponse(
        course_slug=course.slug,
        nodes=[
            GraphNodeSchema(
                concept_id=c.slug,
                title=c.title,
                description=c.description,
                tier=c.tier,
                co_ids=list(c.co_ids_json),
                study_note_md=c.study_note_md,
            )
            for c in concepts
        ],
        edges=edges,
    )
