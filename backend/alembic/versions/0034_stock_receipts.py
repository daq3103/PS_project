"""Add stock_receipts table and link inventory_lots to receipts."""
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0034_stock_receipts"
down_revision = "0033_seasonal_decor"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "stock_receipts",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("receipt_no", sa.String(40), nullable=False),
        sa.Column("supplier_name", sa.String(200), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("receipt_no", name="uq_stock_receipts_no"),
    )
    op.add_column(
        "inventory_lots",
        sa.Column(
            "receipt_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("stock_receipts.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index("ix_inventory_lots_receipt_id", "inventory_lots", ["receipt_id"])


def downgrade():
    op.drop_index("ix_inventory_lots_receipt_id", table_name="inventory_lots")
    op.drop_column("inventory_lots", "receipt_id")
    op.drop_table("stock_receipts")
