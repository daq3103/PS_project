from datetime import datetime
from decimal import Decimal
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class PayOSTransactionLog(Base):
    __tablename__ = "payos_transaction_logs"
    __table_args__ = (
        CheckConstraint(
            "order_code = trunc(order_code) AND amount = trunc(amount)",
            name="ck_payos_transaction_logs_integer_values",
        ),
        CheckConstraint(
            "status IN ('matched', 'amount_mismatch', 'order_not_found', 'duplicate')",
            name="ck_payos_transaction_logs_status",
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # Webhook validation accepts positive integers without a fixed-width limit.
    order_code: Mapped[Decimal] = mapped_column(Numeric)
    amount: Mapped[Decimal] = mapped_column(Numeric)
    description: Mapped[str | None] = mapped_column(Text)
    reference: Mapped[str] = mapped_column(String(150))
    counter_account_name: Mapped[str | None] = mapped_column(Text)
    counter_account_number: Mapped[str | None] = mapped_column(Text)
    order_id: Mapped[UUID | None] = mapped_column(ForeignKey("orders.id", ondelete="SET NULL"))
    shop_order_code: Mapped[str | None] = mapped_column(String(12))
    status: Mapped[str] = mapped_column(String(20))
