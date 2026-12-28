"""Add source column to conversations for platform tracking (chat vs whatsapp)

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-28

"""
from typing import Sequence, Union

from alembic import op
from sqlalchemy import text

revision: str = "0010"
down_revision: Union[str, None] = "0009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.get_bind().execute(text(
        "ALTER TABLE conversations ADD COLUMN IF NOT EXISTS source VARCHAR(16) DEFAULT 'chat'"
    ))
    # Back-fill existing WhatsApp conversations (their IDs start with "wa:")
    op.get_bind().execute(text(
        "UPDATE conversations SET source = 'whatsapp' WHERE id LIKE 'wa:%' AND source IS NULL OR source = 'chat' AND id LIKE 'wa:%'"
    ))


def downgrade() -> None:
    pass
