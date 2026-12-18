"""Order status transitions with optimistic locking (design v1.3)."""

from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.commerce import Order, OrderStatusHistory
from app.worker.commerce_outbox import record_job

CUSTOMER_EMAIL_STATUSES = frozenset({"confirmed", "shipped", "delivered", "cancelled"})


async def transition_order(
    session: AsyncSession,
    order_id: UUID,
    from_status: str,
    to_status: str,
    actor_type: str,
    actor_user_id: UUID | None = None,
    note: str | None = None,
) -> Order:
    result = await session.execute(
        update(Order)
        .where(Order.id == order_id, Order.status == from_status)
        .values(status=to_status)
    )
    if result.rowcount != 1:  # type: ignore[attr-defined]
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"Không thể chuyển trạng thái từ {from_status} sang {to_status}",
        )
    order = await session.get(Order, order_id)
    if not order:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Đơn hàng không tồn tại")

    if to_status == "confirmed" and order.payment_method != "cod":
        from app.modules.analytics.marketing import release_purchase
        await release_purchase(session, order)

    session.add(
        OrderStatusHistory(
            order_id=order_id,
            from_status=from_status,
            to_status=to_status,
            actor_user_id=actor_user_id,
            actor_type=actor_type,
            note=note,
        )
    )
    if to_status in CUSTOMER_EMAIL_STATUSES:
        await record_job(
            session, "send_order_status_email", f"{order_id}:{to_status}",
            {"order_id": str(order_id), "order_status": to_status, "note": note if to_status == "cancelled" else None},
        )
    await session.flush()
    return order
