"""Add print text fields and product combos."""

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision = "0029_print_text_and_combos"
down_revision = "0028_payos_transaction_logs"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "products",
        sa.Column(
            "requires_print_text",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "products",
        sa.Column(
            "print_text_max_length",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("30"),
        ),
    )
    op.create_check_constraint(
        "ck_products_print_text_max_length",
        "products",
        "print_text_max_length >= 1 AND print_text_max_length <= 100",
    )
    op.add_column(
        "products",
        sa.Column(
            "is_combo",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )

    op.add_column("cart_items", sa.Column("print_text", sa.Text(), nullable=True))
    op.add_column(
        "cart_items",
        sa.Column("combo_print_texts", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )
    op.execute(
        "ALTER TABLE cart_items DROP CONSTRAINT IF EXISTS cart_items_cart_id_variant_id_key"
    )
    op.execute(
        """
        CREATE UNIQUE INDEX uq_cart_items_line
        ON cart_items (
            cart_id,
            variant_id,
            COALESCE(print_text, ''),
            COALESCE(combo_print_texts, '{}'::jsonb)
        )
        """
    )

    op.add_column("order_items", sa.Column("print_text", sa.Text(), nullable=True))
    op.add_column(
        "order_items",
        sa.Column(
            "parent_item_id",
            sa.Uuid(),
            sa.ForeignKey("order_items.id", ondelete="CASCADE"),
            nullable=True,
        ),
    )
    op.create_index("ix_order_items_parent_item_id", "order_items", ["parent_item_id"])

    op.create_table(
        "combo_components",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "combo_product_id",
            sa.Uuid(),
            sa.ForeignKey("products.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "component_variant_id",
            sa.Uuid(),
            sa.ForeignKey("product_variants.id", ondelete="RESTRICT"),
            nullable=False,
        ),
        sa.Column("qty", sa.Integer(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.CheckConstraint("qty >= 1", name="ck_combo_components_qty_positive"),
    )
    op.create_index(
        "ix_combo_components_combo_product_id",
        "combo_components",
        ["combo_product_id"],
    )
    op.create_index(
        "ix_combo_components_component_variant_id",
        "combo_components",
        ["component_variant_id"],
    )


def downgrade():
    op.drop_index("ix_combo_components_component_variant_id", table_name="combo_components")
    op.drop_index("ix_combo_components_combo_product_id", table_name="combo_components")
    op.drop_table("combo_components")

    op.drop_index("ix_order_items_parent_item_id", table_name="order_items")
    op.drop_column("order_items", "parent_item_id")
    op.drop_column("order_items", "print_text")

    op.execute("DROP INDEX IF EXISTS uq_cart_items_line")
    op.drop_column("cart_items", "combo_print_texts")
    op.drop_column("cart_items", "print_text")
    op.create_unique_constraint(
        "cart_items_cart_id_variant_id_key",
        "cart_items",
        ["cart_id", "variant_id"],
    )

    op.drop_column("products", "is_combo")
    op.drop_constraint("ck_products_print_text_max_length", "products", type_="check")
    op.drop_column("products", "print_text_max_length")
    op.drop_column("products", "requires_print_text")
