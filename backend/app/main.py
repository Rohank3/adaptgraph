"""FastAPI application entry point (Lane M1)."""

from __future__ import annotations

from typing import Literal

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from app.api.router import api_router
from app.config import get_settings


class HealthResponse(BaseModel):
    status: Literal["ok"]
    version: str
    llm_provider: Literal["none", "gemini", "openai"]
    database: Literal["sqlite", "postgres", "configured"]


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "Prerequisite-aware adaptive learning API for Data Structures (TechFiesta'27 EE-01). "
            "Deterministic BKT/DAG engine owns every score; optional LLM phrasing defaults to none."
        ),
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/v1/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        url = settings.database_url.lower()
        if url.startswith("sqlite"):
            db_kind: Literal["sqlite", "postgres", "configured"] = "sqlite"
        elif url.startswith("postgres"):
            db_kind = "postgres"
        else:
            db_kind = "configured"
        return HealthResponse(
            status="ok",
            version=settings.app_version,
            llm_provider=settings.llm_provider,
            database=db_kind,
        )

    app.include_router(api_router)

    return app


app = create_app()
