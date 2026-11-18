from datetime import datetime
from decimal import Decimal
from typing import Annotated
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Path, Response
from pydantic import BaseModel, ConfigDict, computed_field, field_serializer, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import require_shop_staff
from app.models.payos_transaction_log import PayOSTransactionLog
from app.modules.payment.payos import PayOSProvider
from app.modules.payment.transaction_log import (
    HISTORY_LIMIT,
    NEWEST_FIRST,
    STATUS_LABELS,
    TransactionStatus,
)

router = APIRouter(
    prefix="/api/v1/admin/shop/transactions",
    tags=["admin"],
    dependencies=[Depends(require_shop_staff)],
)


class TransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    received_at: datetime
    order_code: Decimal
    amount: int
    description: str | None
    reference: str
    counter_account_name: str | None
    counter_account_number: str | None
    order_id: UUID | None
    shop_order_code: str | None
    status: TransactionStatus

    @field_serializer("order_code")
    def serialize_order_code(self, value: Decimal) -> str:
        # Send an exact identifier to the browser even outside JavaScript's safe integer range.
        return str(int(value))

    @computed_field
    @property
    def status_label(self) -> str:
        return STATUS_LABELS[self.status]


class TransactionListOut(BaseModel):
    items: list[TransactionOut]
    matched_total: int


class PayOSReceipt(BaseModel):
    reference: str
    amount: int
    description: str | None = None


class PayOSSnapshot(BaseModel):
    status: str
    amount: int
    amountPaid: int
    transactions: list[PayOSReceipt]

    @field_validator("transactions", mode="before")
    @classmethod
    def normalize_empty_transactions(cls, value):
        # payOS documents an empty object for a link without transactions.
        return [] if value == {} else value


@router.get("")
async def list_transactions(
    response: Response,
    status: TransactionStatus | None = None,
    db: AsyncSession = Depends(get_db),
) -> TransactionListOut:
    query = select(PayOSTransactionLog).order_by(*NEWEST_FIRST).limit(HISTORY_LIMIT)
    if status is not None:
        query = query.where(PayOSTransactionLog.status == status)
    rows = (await db.scalars(query)).all()
    response.headers["Cache-Control"] = "private, no-store"
    items = [TransactionOut.model_validate(row) for row in rows]
    return TransactionListOut(
        items=items,
        matched_total=sum(row.amount for row in items if row.status == TransactionStatus.MATCHED),
    )


@router.get("/{code}/payos")
async def lookup_payos(
    code: Annotated[str, Path(pattern=r"^[1-9][0-9]*$", max_length=4300)],
    response: Response,
) -> PayOSSnapshot:
    try:
        data = await PayOSProvider().request("GET", f"/v2/payment-requests/{code}")
        snapshot = PayOSSnapshot.model_validate(data)
    except (httpx.HTTPError, RuntimeError, ValueError, AttributeError):
        raise HTTPException(
            502, "Không tra được giao dịch từ payOS. Vui lòng thử lại sau."
        ) from None
    response.headers["Cache-Control"] = "private, no-store"
    return snapshot
