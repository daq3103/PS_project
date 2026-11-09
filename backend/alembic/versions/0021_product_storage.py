"""Keep existing external URLs; new uploads store only keys."""
import sqlalchemy as sa

from alembic import op

revision = "0021_product_storage"
down_revision = "0020"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("product_images", sa.Column("storage_key", sa.Text(), nullable=True))
    op.alter_column("product_images", "r2_url", nullable=True)


def downgrade():
    # Refuse a lossy downgrade while managed images exist.
    connection = op.get_bind()
    if connection.scalar(sa.text("SELECT count(*) FROM product_images WHERE storage_key IS NOT NULL")):
        raise RuntimeError("Cần xuất ảnh có storage_key trước khi downgrade")
    op.alter_column("product_images", "r2_url", nullable=False)
    op.drop_column("product_images", "storage_key")
