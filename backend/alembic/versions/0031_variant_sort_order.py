"""Add sort_order to product_variants for custom display ordering."""
import sqlalchemy as sa

from alembic import op

revision = "0031_variant_sort_order"
down_revision = "0030_product_gallery_video"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "product_variants",
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
    )
    op.execute(
        """
        WITH ranked AS (
            SELECT id, ROW_NUMBER() OVER (PARTITION BY product_id ORDER BY created_at, id) - 1 AS rn
            FROM product_variants
        )
        UPDATE product_variants pv
        SET sort_order = ranked.rn
        FROM ranked
        WHERE pv.id = ranked.id
        """
    )


def downgrade():
    op.drop_column("product_variants", "sort_order")
