"""enforce composite fks and attempt restrict

Revision ID: 00df2f355069
Revises: f4053234408e
Create Date: 2026-12-25 17:35:41.410868
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '00df2f355069'
down_revision: str | Sequence[str] | None = 'f4053234408e'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table('concepts', schema=None) as batch_op:
        batch_op.create_unique_constraint('uq_concepts_id_course', ['id', 'course_id'])

    with op.batch_alter_table('questions', schema=None) as batch_op:
        batch_op.create_unique_constraint('uq_questions_id_concept', ['id', 'concept_id'])
        batch_op.create_foreign_key(
            'fk_questions_concept_course',
            'concepts',
            ['concept_id', 'course_id'],
            ['id', 'course_id'],
            ondelete='CASCADE',
        )

    with op.batch_alter_table('attempts', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('fk_attempts_learner_id_learners'), type_='foreignkey')
        batch_op.create_foreign_key(
            'fk_attempts_question_concept',
            'questions',
            ['question_id', 'concept_id'],
            ['id', 'concept_id'],
            ondelete='RESTRICT',
        )
        batch_op.create_foreign_key(
            batch_op.f('fk_attempts_learner_id_learners'),
            'learners',
            ['learner_id'],
            ['id'],
            ondelete='RESTRICT',
        )


def downgrade() -> None:
    with op.batch_alter_table('attempts', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('fk_attempts_learner_id_learners'), type_='foreignkey')
        batch_op.drop_constraint('fk_attempts_question_concept', type_='foreignkey')
        batch_op.create_foreign_key(
            batch_op.f('fk_attempts_learner_id_learners'),
            'learners',
            ['learner_id'],
            ['id'],
            ondelete='CASCADE',
        )

    with op.batch_alter_table('questions', schema=None) as batch_op:
        batch_op.drop_constraint('fk_questions_concept_course', type_='foreignkey')
        batch_op.drop_constraint('uq_questions_id_concept', type_='unique')

    with op.batch_alter_table('concepts', schema=None) as batch_op:
        batch_op.drop_constraint('uq_concepts_id_course', type_='unique')
