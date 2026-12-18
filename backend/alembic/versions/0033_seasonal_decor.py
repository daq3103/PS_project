"""Add seasonal theme and announcement banner fields to site_theme_settings."""
import sqlalchemy as sa

from alembic import op

revision = "0033_seasonal_decor"
down_revision = "0032_site_theme_settings"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "site_theme_settings",
        sa.Column("seasonal_theme", sa.String(32), nullable=False, server_default="none"),
    )
    op.add_column(
        "site_theme_settings",
        sa.Column("seasonal_banner_text", sa.String(200), nullable=True),
    )
    op.add_column(
        "site_theme_settings",
        sa.Column("seasonal_banner_href", sa.String(300), nullable=True),
    )


def downgrade():
    op.drop_column("site_theme_settings", "seasonal_banner_href")
    op.drop_column("site_theme_settings", "seasonal_banner_text")
    op.drop_column("site_theme_settings", "seasonal_theme")