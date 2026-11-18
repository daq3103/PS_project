"""Store product video references; video files remain in R2."""
import sqlalchemy as sa

from alembic import op

revision = "0022_product_video"
down_revision = "0021_product_storage"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("products", sa.Column("video_storage_key", sa.Text(), nullable=True))
    op.create_table(
        "product_video_uploads",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("product_id", sa.UUID(), sa.ForeignKey("products.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("storage_key", sa.Text(), nullable=False, unique=True),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_product_video_uploads_product_id", "product_video_uploads", ["product_id"])


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT count(*) FROM products WHERE video_storage_key IS NOT NULL")):
        raise RuntimeError("Cần xuất video sản phẩm trước khi downgrade")
    op.drop_table("product_video_uploads")
    op.drop_column("products", "video_storage_key")
