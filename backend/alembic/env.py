"""Alembic migration environment supporting SQLite batch mode and PostgreSQL 16."""

from __future__ import annotations

from logging.config import fileConfig

from sqlalchemy import create_engine, pool, text

import app.models  # noqa: F401
from alembic import context
from app.config import get_settings
from app.db.base import Base

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _get_url() -> str:
    configured = config.get_main_option("sqlalchemy.url")
    if configured:
        return configured
    return get_settings().database_url


def run_migrations_offline() -> None:
    """Run migrations in offline mode without a live database connection."""
    url = _get_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_as_batch=True,
        compare_type=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in online mode using a dedicated SQLAlchemy Engine."""
    url = _get_url()
    is_sqlite = url.lower().startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    connectable = create_engine(
        url,
        connect_args=connect_args,
        poolclass=pool.NullPool,
    )

    try:
        with connectable.connect() as connection:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                render_as_batch=True,
                compare_type=True,
            )

            with context.begin_transaction():
                context.run_migrations()

            if is_sqlite:
                violations = connection.execute(
                    text("PRAGMA foreign_key_check")
                ).fetchall()
                if violations:
                    raise RuntimeError(
                        "SQLite foreign_key_check failed after migration: "
                        f"{violations}"
                    )
    finally:
        connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
