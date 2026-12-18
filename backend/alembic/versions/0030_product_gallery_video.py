"""Add separate gallery video key for product media slider."""
import sqlalchemy as sa

from alembic import op

revision = "0030_product_gallery_video"
down_revision = "0029_print_text_and_combos"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("products", sa.Column("gallery_video_storage_key", sa.Text(), nullable=True))


def downgrade():
    op.drop_column("products", "gallery_video_storage_key")
