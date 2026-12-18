"""Allow anonymous cart and checkout actions separately from vitals."""
from alembic import op

revision = "0037_shop_events"
down_revision = "0036_lot_received_date"
branch_labels = depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout = '3s'")
    op.drop_constraint("analytics_events_kind_check", "analytics_events", type_="check")
    op.create_check_constraint("analytics_events_kind_check", "analytics_events",
        "kind IN ('page_view','add_to_cart','begin_checkout','LCP','INP','CLS','TTFB')")


def downgrade():
    # Preserve collected events, but reject new action kinds after downgrade.
    op.drop_constraint("analytics_events_kind_check", "analytics_events", type_="check")
    op.execute("""ALTER TABLE analytics_events ADD CONSTRAINT analytics_events_kind_check
        CHECK (kind IN ('page_view','LCP','INP','CLS','TTFB')) NOT VALID""")
