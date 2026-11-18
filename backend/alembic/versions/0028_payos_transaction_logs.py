"""Store the 30 most recent payOS webhook transactions."""

import sqlalchemy as sa

from alembic import op

revision = "0028_payos_transaction_logs"
down_revision = "0027_policy_pages"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "payos_transaction_logs",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column(
            "received_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("order_code", sa.Numeric(), nullable=False),
        sa.Column("amount", sa.Numeric(), nullable=False),
        sa.Column("description", sa.Text()),
        sa.Column("reference", sa.String(150), nullable=False),
        sa.Column("counter_account_name", sa.Text()),
        sa.Column("counter_account_number", sa.Text()),
        sa.Column("order_id", sa.Uuid(), sa.ForeignKey("orders.id", ondelete="SET NULL")),
        sa.Column("shop_order_code", sa.String(12)),
        sa.Column("status", sa.String(20), nullable=False),
        sa.CheckConstraint(
            "order_code = trunc(order_code) AND amount = trunc(amount)",
            name="ck_payos_transaction_logs_integer_values",
        ),
        sa.CheckConstraint(
            "status IN ('matched', 'amount_mismatch', 'order_not_found', 'duplicate')",
            name="ck_payos_transaction_logs_status",
        ),
    )


def downgrade():
    op.drop_table("payos_transaction_logs")
