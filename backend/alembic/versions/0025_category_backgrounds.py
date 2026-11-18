"""Per-category hero/background image for Shop and category pages."""

import sqlalchemy as sa

from alembic import op

revision = "0025_category_backgrounds"
down_revision = "0024_home_banners"
branch_labels = None
depends_on = None

CATEGORY_BG_KEY = sa.String(80)


def upgrade():
    op.add_column("categories", sa.Column("background_image_key", CATEGORY_BG_KEY, nullable=True))


def downgrade():
    op.drop_column("categories", "background_image_key")