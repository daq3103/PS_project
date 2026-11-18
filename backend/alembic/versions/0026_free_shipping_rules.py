"""Add regional free-shipping rules."""

import sqlalchemy as sa

from alembic import op

revision = "0026_free_shipping_rules"
down_revision = "0025_category_backgrounds"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "free_shipping_rules",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("minimum_subtotal", sa.Integer(), nullable=False),
        sa.Column("areas", sa.JSON(), nullable=False),
        sa.CheckConstraint("minimum_subtotal >= 0", name="ck_free_shipping_minimum"),
    )


def downgrade():
    op.drop_table("free_shipping_rules")
