"""Learner creation and profile routes (Routes 4-5)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.api.auth import generate_session_token, hash_session_token
from app.api.deps import AuthenticatedLearner, DbSession
from app.api.services import build_learner_profile
from app.models.course import Course
from app.models.learner import Learner
from app.schemas.learner import (
    LearnerCreateRequest,
    LearnerCreateResponse,
    LearnerProfileResponse,
)

router = APIRouter(prefix="/learners", tags=["learners"])


@router.post("", response_model=LearnerCreateResponse, status_code=status.HTTP_201_CREATED)
def create_learner(payload: LearnerCreateRequest, db: DbSession) -> LearnerCreateResponse:
    course = db.scalar(select(Course).where(Course.slug == payload.course_slug))
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Course '{payload.course_slug}' not found.",
        )

    raw_token = generate_session_token()
    learner = Learner(
        name=payload.name.strip(),
        email=payload.email.strip(),
        target_date=payload.target_date,
        course_id=course.id,
        session_token_hash=hash_session_token(raw_token),
    )
    db.add(learner)
    db.commit()
    db.refresh(learner)

    return LearnerCreateResponse(
        learner_id=learner.id,
        name=learner.name,
        course_slug=course.slug,
        target_date=learner.target_date,
        session_token=raw_token,
    )


@router.get("/{learner_id}/profile", response_model=LearnerProfileResponse)
def get_learner_profile(
    learner: AuthenticatedLearner,
    db: DbSession,
) -> LearnerProfileResponse:
    return build_learner_profile(db, learner)
