"""Configurable homepage advertising carousel."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0024_home_banners"
down_revision = "0023_shop_shipping"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table("home_banner_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("interval_seconds", sa.Integer(), nullable=False, server_default="5"),
        sa.Column("slides", postgresql.JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
        sa.CheckConstraint("id = 1", name="ck_home_banner_singleton"),
        sa.CheckConstraint("interval_seconds BETWEEN 2 AND 60", name="ck_home_banner_interval"),
    )


def downgrade():
    op.drop_table("home_banner_settings")
