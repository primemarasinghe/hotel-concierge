"""Add payment_id and payment_status to bookings

Revision ID: 0008
Revises: 0007
Create Date: 2026-12-01

"""
from typing import Sequence, Union

from alembic import op
from sqlalchemy import text

revision: str = "0008"
down_revision: Union[str, None] = "0007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.get_bind().execute(text(
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_id VARCHAR(80)"
    ))
    op.get_bind().execute(text(
        "ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_status VARCHAR(20)"
    ))


def downgrade() -> None:
    pass
