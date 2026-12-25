"""FastAPI Annotated dependency aliases."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends
from sqlalchemy.orm import Session

from app.api.auth import require_learner
from app.api.engine_port import EnginePort, get_engine_port
from app.api.services import get_llm_service
from app.db.session import get_db
from app.llm import LLMService
from app.models.learner import Learner

DbSession = Annotated[Session, Depends(get_db)]
EngineDep = Annotated[EnginePort, Depends(get_engine_port)]
LLMDep = Annotated[LLMService, Depends(get_llm_service)]
AuthenticatedLearner = Annotated[Learner, Depends(require_learner)]
