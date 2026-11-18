"""Shop shipping fees configurable from admin (singleton row)."""

import sqlalchemy as sa
from alembic import op

revision = "0023_shop_shipping"
down_revision = "0022_product_video"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "shop_shipping_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("shipping_base_fee", sa.BigInteger(), nullable=False),
        sa.Column("shipping_per_kg_fee", sa.BigInteger(), nullable=False, server_default="0"),
        sa.CheckConstraint("id = 1", name="ck_shop_shipping_singleton"),
        sa.CheckConstraint("shipping_base_fee >= 0", name="ck_shop_shipping_base_nonneg"),
        sa.CheckConstraint("shipping_per_kg_fee >= 0", name="ck_shop_shipping_kg_nonneg"),
    )
    op.execute(
        sa.text(
            "INSERT INTO shop_shipping_settings (id, shipping_base_fee, shipping_per_kg_fee) "
            "VALUES (1, 30000, 0)"
        )
    )


def downgrade():
    op.drop_table("shop_shipping_settings")