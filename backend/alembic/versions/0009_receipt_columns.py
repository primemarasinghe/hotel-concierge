"""Add payment receipt columns to bookings

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-19

"""
from typing import Sequence, Union

from alembic import op
from sqlalchemy import text

revision: str = "0009"
down_revision: Union[str, None] = "0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    bind.execute(text("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_receipt_path VARCHAR(500)"))
    bind.execute(text("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_receipt_name VARCHAR(200)"))
    bind.execute(text("ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_receipt_at TIMESTAMPTZ"))


def downgrade() -> None:
    pass
