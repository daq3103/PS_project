from decimal import Decimal
from enum import StrEnum

from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.fulfillment import Payment
from app.models.payos_transaction_log import PayOSTransactionLog


class TransactionStatus(StrEnum):
    MATCHED = "matched"
    AMOUNT_MISMATCH = "amount_mismatch"
    ORDER_NOT_FOUND = "order_not_found"
    DUPLICATE = "duplicate"


STATUS_LABELS = {
    TransactionStatus.MATCHED: "Khớp đơn",
    TransactionStatus.AMOUNT_MISMATCH: "Lệch tiền",
    TransactionStatus.ORDER_NOT_FOUND: "Không tìm thấy đơn",
    TransactionStatus.DUPLICATE: "Trùng lặp",
}

HISTORY_LIMIT = 30
NEWEST_FIRST = (PayOSTransactionLog.received_at.desc(), PayOSTransactionLog.id.desc())


def optional_text(value: object) -> str | None:
    # PostgreSQL text cannot store NUL characters.
    return (value.replace("\x00", "") or None) if isinstance(value, str) else None


async def record_transaction(
    db: AsyncSession,
    data: dict,
    status: TransactionStatus,
    payment: Payment | None,
    shop_code: str,
):
    db.add(
        PayOSTransactionLog(
            order_code=Decimal(data["orderCode"]),
            amount=Decimal(data["amount"]),
            description=optional_text(data.get("description")),
            reference=data["reference"],
            counter_account_name=optional_text(data.get("counterAccountName")),
            counter_account_number=optional_text(data.get("counterAccountNumber")),
            order_id=payment.order_id if payment else None,
            shop_order_code=shop_code if payment else None,
            status=status,
        )
    )
    await db.flush()
    # Take any foreign-key locks before serializing pruning. Each worker sees the
    # previous worker's committed rows plus its own insert when it prunes.
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended('payos-transaction-logs', 0))")
    )
    older_ids = select(PayOSTransactionLog.id).order_by(*NEWEST_FIRST).offset(HISTORY_LIMIT)
    await db.execute(delete(PayOSTransactionLog).where(PayOSTransactionLog.id.in_(older_ids)))
