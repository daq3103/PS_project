"""Add site_theme_settings table for customizable storefront and admin colors."""
import sqlalchemy as sa

from alembic import op

revision = "0032_site_theme_settings"
down_revision = "0031_variant_sort_order"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "site_theme_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "storefront_theme",
            sa.String(32),
            nullable=False,
            server_default="forest",
        ),
        sa.Column(
            "admin_theme",
            sa.String(32),
            nullable=False,
            server_default="forest",
        ),
        sa.CheckConstraint("id = 1", name="ck_site_theme_singleton"),
    )


def downgrade():
    op.drop_table("site_theme_settings")