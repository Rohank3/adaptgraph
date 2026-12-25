"""Passwordless learner token generation, SHA-256 hashing, and FastAPI auth dependency."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.learner import Learner


def generate_session_token() -> str:
    """Generate a cryptographically random opaque learner session token."""
    return secrets.token_urlsafe(32)


def hash_session_token(token: str) -> str:
    """Return the SHA-256 hex digest of an opaque session token."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def require_learner(
    learner_id: str,
    db: Annotated[Session, Depends(get_db)],
    x_learner_token: Annotated[str | None, Header(alias="X-Learner-Token")] = None,
) -> Learner:
    """Verify X-Learner-Token against the target learner's stored SHA-256 hash."""
    if not x_learner_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing X-Learner-Token header.",
        )

    learner = db.scalar(select(Learner).where(Learner.id == learner_id))
    if learner is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Learner not found.",
        )

    candidate_hash = hash_session_token(x_learner_token)
    if not hmac.compare_digest(candidate_hash, learner.session_token_hash):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid X-Learner-Token for this learner.",
        )

    return learner
