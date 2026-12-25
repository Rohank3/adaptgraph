"""Top-level /api/v1 router assembling all M2 route modules."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.courses import router as courses_router
from app.api.diagnostic import router as diagnostic_router
from app.api.learners import router as learners_router
from app.api.practice import router as practice_router
from app.api.progress import router as progress_router
from app.api.sandbox import router as sandbox_router

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(courses_router)
api_router.include_router(learners_router)
api_router.include_router(diagnostic_router)
api_router.include_router(practice_router)
api_router.include_router(progress_router)
api_router.include_router(sandbox_router)
