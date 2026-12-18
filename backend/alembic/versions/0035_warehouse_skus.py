"""Add warehouse_skus: warehouse-first SKU flow.

Lots reference a warehouse SKU; product variants link to a SKU later.
Backfill creates one warehouse SKU per existing variant (sharing the same id)
so all current lots and links stay consistent.
"""
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0035_warehouse_skus"
down_revision = "0034_stock_receipts"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "warehouse_skus",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column("sku", sa.String(100), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("unit", sa.String(30), nullable=False, server_default="cái"),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("sku", name="uq_warehouse_skus_sku"),
    )

    op.add_column(
        "product_variants",
        sa.Column(
            "warehouse_sku_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("warehouse_skus.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_unique_constraint(
        "uq_product_variants_warehouse_sku", "product_variants", ["warehouse_sku_id"]
    )

    op.add_column(
        "inventory_lots",
        sa.Column(
            "sku_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("warehouse_skus.id", ondelete="RESTRICT"),
            nullable=True,
        ),
    )

    # Backfill: one warehouse SKU per existing variant, reusing the variant id.
    op.execute("""
        INSERT INTO warehouse_skus (id, sku, name, unit, created_at)
        SELECT pv.id,
               pv.sku,
               p.name || ' · ' || pv.title,
               COALESCE(NULLIF(TRIM(pv.options->>'unit'), ''), 'cái'),
               NOW()
        FROM product_variants pv
        JOIN products p ON p.id = pv.product_id
    """)
    op.execute("UPDATE product_variants SET warehouse_sku_id = id")
    op.execute("UPDATE inventory_lots SET sku_id = variant_id")

    op.alter_column("inventory_lots", "sku_id", nullable=False)
    op.alter_column("inventory_lots", "variant_id", nullable=True)
    op.drop_constraint(
        "inventory_lots_variant_id_lot_no_key", "inventory_lots", type_="unique"
    )
    op.create_unique_constraint("uq_inventory_lots_sku_lot", "inventory_lots", ["sku_id", "lot_no"])
    op.create_index("ix_inventory_lots_sku_id", "inventory_lots", ["sku_id"])


def downgrade():
    # Restore variant_id from the variant↔SKU link. SKU-first lots that were
    # never linked have no variant and must be removed before downgrading.
    op.execute("""
        UPDATE inventory_lots il
        SET variant_id = pv.id
        FROM product_variants pv
        WHERE pv.warehouse_sku_id = il.sku_id AND il.variant_id IS NULL
    """)
    op.execute("DELETE FROM inventory_lots WHERE variant_id IS NULL")
    op.drop_index("ix_inventory_lots_sku_id", table_name="inventory_lots")
    op.drop_constraint("uq_inventory_lots_sku_lot", "inventory_lots", type_="unique")
    op.create_unique_constraint(
        "inventory_lots_variant_id_lot_no_key", "inventory_lots", ["variant_id", "lot_no"]
    )
    op.alter_column("inventory_lots", "variant_id", nullable=False)
    op.drop_column("inventory_lots", "sku_id")
    op.drop_constraint(
        "uq_product_variants_warehouse_sku", "product_variants", type_="unique"
    )
    op.drop_column("product_variants", "warehouse_sku_id")
    op.drop_table("warehouse_skus")
