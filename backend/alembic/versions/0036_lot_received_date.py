"""Add received_date to inventory_lots and clear unused expiry_date values."""
import sqlalchemy as sa

from alembic import op

revision = "0036_lot_received_date"
down_revision = "0035_warehouse_skus"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("inventory_lots", sa.Column("received_date", sa.Date(), nullable=True))
    op.execute(
        """
        UPDATE inventory_lots
        SET received_date = (created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
        WHERE received_date IS NULL
        """
    )
    op.execute(
        """
        UPDATE inventory_lots il
        SET expiry_date = NULL
        WHERE il.expiry_date IS NOT NULL
          AND NOT EXISTS (
              SELECT 1
              FROM product_variants pv
              JOIN products p ON p.id = pv.product_id
              WHERE pv.id = il.variant_id AND p.has_expiry = TRUE
          )
        """
    )


def downgrade():
    op.drop_column("inventory_lots", "received_date")
