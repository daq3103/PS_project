"""Staff admin API (orders, inventory, promotions, reviews, reports, TOTP)."""

from __future__ import annotations

import re
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

import pyotp
from fastapi import (
    APIRouter,
    Body,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cookies import set_auth_cookies
from app.core.database import get_db
from app.core.deps import (
    require_cskh_or_owner,
    require_owner,
    require_platform_manager,
    require_warehouse_or_owner,
)
from app.core.deps import (
    require_shop_staff as require_staff_user,
)
from app.core.encryption import encrypt_secret
from app.core.rate_limit import enforce_rate_limit
from app.models.admin_archive import AdminArchive
from app.models.catalog import Product, ProductVariant, Review
from app.models.commerce import Order, OrderStatusHistory, Promotion
from app.models.fulfillment import Fulfillment, Payment
from app.models.inventory import InventoryLot, StockMovement, StockReceipt, WarehouseSku
from app.models.user import User
from app.modules.admin.archive import archived, visible
from app.modules.customer import auth_service
from app.modules.inventory.fefo_service import _refresh_variant_cache, deduct_on_pack
from app.modules.inventory.reconciliation import LOT_BALANCES_SQL
from app.modules.inventory.sku_service import (
    get_sku_or_404,
    link_variant_sku,
    unlink_variant_sku,
)
from app.modules.order.schemas import OrderOut
from app.modules.order.state import transition_order

router = APIRouter(prefix="/api/v1/admin", tags=["admin"])


class TotpEnrollOut(BaseModel):
    secret: str
    provisioning_uri: str
    message: str = "Thêm khóa vào ứng dụng xác thực, rồi nhập mã 6 số để hoàn tất."


class TotpVerifyIn(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")


class StockAdjustIn(BaseModel):
    lot_id: UUID
    qty_delta: int
    reason: str = Field(
        ...,
        pattern="^(stocktake_adjust|damaged_adjust|manual_correct)$",
    )
    note: str | None = None

    @field_validator("qty_delta")
    @classmethod
    def _qty_delta_nonzero(cls, value: int) -> int:
        if value == 0:
            raise ValueError("qty_delta phải khác 0")
        return value


class LotCreateIn(BaseModel):
    sku_id: UUID | None = None
    variant_id: UUID | None = None  # legacy: resolved to its linked warehouse SKU
    lot_no: str | None = None
    qty: int = Field(gt=0)
    unit_cost: int = Field(ge=0)
    expiry_date: date | None = None
    received_date: date | None = None
    manufactured_date: date | None = None
    note: str | None = None


class ReceiptItemIn(BaseModel):
    sku_id: UUID | None = None
    variant_id: UUID | None = None  # legacy: resolved to its linked warehouse SKU
    lot_no: str | None = None
    qty: int = Field(gt=0)
    unit_cost: int = Field(ge=0)
    expiry_date: date | None = None
    received_date: date | None = None
    manufactured_date: date | None = None
    note: str | None = None


class WarehouseSkuCreateIn(BaseModel):
    sku: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    unit: str = Field(default="cái", min_length=1, max_length=30)
    note: str | None = None


class WarehouseSkuUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    unit: str | None = Field(default=None, min_length=1, max_length=30)
    note: str | None = None


class VariantLinkSkuIn(BaseModel):
    warehouse_sku_id: UUID


class StockReceiptCreateIn(BaseModel):
    supplier_name: str | None = None
    note: str | None = None
    items: list[ReceiptItemIn] = Field(min_length=1, max_length=50)


class PromotionCreateIn(BaseModel):
    code: str
    description: str | None = None
    discount_type: str = Field(pattern="^(percentage|fixed_amount|free_shipping)$")
    discount_value: int = Field(gt=0)
    max_discount_amount: int | None = None
    min_order_subtotal: int = 0
    usage_limit: int | None = None
    usage_limit_per_user: int | None = 1
    starts_at: datetime
    expires_at: datetime


class OrderListOut(BaseModel):
    id: UUID
    order_code: str
    status: str
    payment_method: str
    payment_status: str
    total_amount: int
    customer_name: str
    customer_phone: str
    created_at: datetime
    reservation_expires_at: datetime | None = None
    tracking_code: str | None = None
    label_print_url: str | None = None
    package_count: int | None = None
    total_weight_grams: int | None = None

    model_config = {"from_attributes": True}


class ShipOrderIn(BaseModel):
    carrier_code: Literal["ghn", "ghtk", "viettel_post", "other"] = "ghn"
    tracking_code: str | None = Field(default=None, max_length=100)


class ManualShipmentIn(BaseModel):
    carrier_code: Literal["ghn", "ghtk", "viettel_post", "other"]
    tracking_code: str = Field(min_length=3, max_length=100, pattern=r"^[A-Za-z0-9_-]+$")
    total_weight_grams: int = Field(default=500, ge=1, le=1000000)
    package_count: int = Field(default=1, ge=1, le=10)


class OrderFulfillmentOut(BaseModel):
    carrier_code: str
    tracking_code: str | None = None
    label_print_url: str | None = None
    package_count: int
    total_weight_grams: int
    internal_status: str
    cod_reconciled: bool

    model_config = {"from_attributes": True}


class OrderStatusHistoryOut(BaseModel):
    id: UUID
    from_status: str | None = None
    to_status: str
    actor_type: str
    actor_user_id: UUID | None = None
    note: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class OrderDetailOut(OrderOut):
    status_history: list[OrderStatusHistoryOut] = []
    fulfillment: OrderFulfillmentOut | None = None

    model_config = {"from_attributes": True}


class StockMovementOut(BaseModel):
    id: UUID
    lot_id: UUID
    variant_id: UUID | None = None
    sku_id: UUID | None = None
    sku: str | None = None
    sku_name: str | None = None
    lot_no: str
    qty_delta: int
    reason: str
    ref_type: str | None = None
    ref_id: UUID | None = None
    actor_user_id: UUID | None = None
    note: str | None = None
    created_at: datetime


class PromotionUpdateIn(BaseModel):
    is_active: bool | None = None
    usage_limit: int | None = Field(default=None, ge=1)
    starts_at: datetime | None = None
    expires_at: datetime | None = None


class ReviewApproveIn(BaseModel):
    approve: bool = True


@router.post("/totp/enroll", response_model=TotpEnrollOut)
async def totp_enroll(
    response: Response,
    user: User = Depends(require_owner),
    session: AsyncSession = Depends(get_db),
) -> TotpEnrollOut:
    if user.totp_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Xác thực hai bước đã được bật.")
    await enforce_rate_limit(key=f"rl:owner-enroll:{user.id}", limit=5, window_seconds=60)
    response.headers["Cache-Control"] = "no-store"
    secret = pyotp.random_base32()
    user.totp_secret_encrypted = encrypt_secret(secret)
    await session.flush()
    totp = pyotp.TOTP(secret)
    label = user.email or user.phone or str(user.id)
    uri = totp.provisioning_uri(name=label, issuer_name="PetHome")
    return TotpEnrollOut(secret=secret, provisioning_uri=uri)


@router.post("/totp/verify")
async def totp_verify(
    body: TotpVerifyIn,
    request: Request,
    response: Response,
    user: User = Depends(require_owner),
    session: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    await enforce_rate_limit(key=f"rl:owner-mfa:{user.id}", limit=5, window_seconds=60)
    if not user.totp_secret_encrypted:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Hãy thiết lập xác thực hai bước trước.")
    from app.core.encryption import decrypt_secret_str

    secret = decrypt_secret_str(user.totp_secret_encrypted)
    totp = pyotp.TOTP(secret)
    if not totp.verify(body.code, valid_window=1):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mã xác thực không đúng.")
    user.totp_enabled = True
    await auth_service.revoke_refresh(session, raw_refresh=request.cookies.get("refresh_token"))
    tokens = await auth_service.issue_session(session, user, mfa_verified=True)
    await session.commit()
    set_auth_cookies(response, **tokens)
    response.headers["Cache-Control"] = "no-store"
    return {"totp_enabled": True}


@router.get("/totp/status")
async def totp_status(request: Request, response: Response, user: User = Depends(require_owner)):
    response.headers["Cache-Control"] = "no-store"
    return {"totp_enabled": user.totp_enabled, "session_verified": getattr(request.state, "admin_verified", False)}


class DashboardKpiOut(BaseModel):
    orders_today: int
    revenue_today: int
    pending_orders: int
    pending_reviews: int
    drift_count: int
    out_of_stock_variants: int
    low_stock_variants: int
    lots_expiring_30d: int
    recent_orders: list[OrderListOut]


@router.get("/dashboard", response_model=DashboardKpiOut)
async def dashboard(
    _staff: User = Depends(require_staff_user),
    session: AsyncSession = Depends(get_db),
) -> DashboardKpiOut:
    today = datetime.now(UTC).date()
    today_start = datetime.combine(today, datetime.min.time(), tzinfo=UTC)

    orders_today = await session.scalar(
        select(func.count()).where(Order.created_at >= today_start)
    )
    revenue_today = await session.scalar(
        select(func.coalesce(func.sum(Order.total_amount), 0)).where(
            Order.created_at >= today_start,
            Order.status != "cancelled",
        )
    )
    pending_orders = await session.scalar(
        select(func.count()).where(Order.status == "pending")
    )
    pending_reviews = await session.scalar(
        select(func.count()).where(Review.is_approved.is_(False))
    )
    out_of_stock = await session.scalar(
        select(func.count()).where(
            ProductVariant.is_active.is_(True),
            ProductVariant.cached_available_qty == 0,
        )
    )
    low_stock = await session.scalar(
        select(func.count()).where(
            ProductVariant.is_active.is_(True),
            ProductVariant.cached_available_qty > 0,
            ProductVariant.cached_available_qty <= ProductVariant.low_stock_threshold,
        )
    )
    expiry_cutoff = date.today() + timedelta(days=30)
    lots_expiring = await session.scalar(
        select(func.count()).where(
            InventoryLot.status == "active",
            InventoryLot.expiry_date.isnot(None),
            InventoryLot.expiry_date <= expiry_cutoff,
        )
    )

    # drift count
    drift_rows = (
        await session.execute(
            text(f"""
                SELECT COUNT(*) AS drift_count FROM (
                    {LOT_BALANCES_SQL}
                ) t
                WHERE qty_on_hand != movements_sum
            """)
        )
    ).mappings().first()
    drift_count = int(drift_rows["drift_count"]) if drift_rows else 0

    recent_rows = (await session.scalars(
        select(Order).where(visible(Order.id, "orders")).order_by(Order.created_at.desc()).limit(5)
    )).all()
    recent: list[OrderListOut] = []
    for o in recent_rows:
        ff = await session.scalar(
            select(Fulfillment)
            .where(Fulfillment.order_id == o.id)
            .order_by(Fulfillment.attempt_no.desc())
            .limit(1)
        )
        base = OrderListOut.model_validate(o)
        if ff:
            base.tracking_code = ff.tracking_code
            base.label_print_url = ff.label_print_url
            base.package_count = ff.package_count
            base.total_weight_grams = ff.total_weight_grams
        recent.append(base)

    return DashboardKpiOut(
        orders_today=orders_today or 0,
        revenue_today=revenue_today or 0,
        pending_orders=pending_orders or 0,
        pending_reviews=pending_reviews or 0,
        drift_count=drift_count,
        out_of_stock_variants=out_of_stock or 0,
        low_stock_variants=low_stock or 0,
        lots_expiring_30d=lots_expiring or 0,
        recent_orders=recent,
    )


@router.get("/orders", response_model=list[OrderListOut])
async def list_orders(
    status_filter: str | None = Query(default=None, alias="status"),
    view: Literal["active", "closed", "all"] = "all",
    report_metric: Literal["all", "cancelled", "ordered", "delivered", "paid", "discount"] | None = None,
    q: str | None = Query(default=None, max_length=100),
    payment_method: str | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _staff: User = Depends(require_staff_user),
    session: AsyncSession = Depends(get_db),
) -> list[OrderListOut]:
    stmt = select(Order).where(visible(Order.id, "orders")).order_by(Order.created_at.desc())
    needs_followup = Order.status.notin_(("delivered", "cancelled", "returned"))
    if view == "active":
        stmt = stmt.where(needs_followup)
    elif view == "closed":
        stmt = stmt.where(~needs_followup)
    if status_filter == "confirmed":
        stmt = stmt.where(Order.status.in_(("confirmed", "packed")))
    elif status_filter:
        stmt = stmt.where(Order.status == status_filter)
    if report_metric == "cancelled":
        stmt = stmt.where(Order.status == "cancelled")
    elif report_metric == "delivered":
        stmt = stmt.where(Order.status == "delivered")
    elif report_metric == "ordered":
        stmt = stmt.where(Order.status != "cancelled")
    elif report_metric == "paid":
        stmt = stmt.where(Order.status != "cancelled", Order.payment_status.in_(("paid", "overpaid")))
    elif report_metric == "discount":
        stmt = stmt.where(Order.status != "cancelled", Order.discount_amount > 0)
    if q:
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            (Order.order_code.ilike(term))
            | (Order.customer_phone.ilike(term))
            | (Order.customer_name.ilike(term))
        )
    if payment_method:
        stmt = stmt.where(Order.payment_method == payment_method)
    if date_from:
        stmt = stmt.where(Order.created_at >= datetime.combine(date_from, datetime.min.time(), tzinfo=ZoneInfo("Asia/Ho_Chi_Minh")))
    if date_to:
        stmt = stmt.where(Order.created_at < datetime.combine(date_to + timedelta(days=1), datetime.min.time(), tzinfo=ZoneInfo("Asia/Ho_Chi_Minh")))
    stmt = stmt.offset(offset).limit(limit)
    rows = (await session.scalars(stmt)).all()
    out: list[OrderListOut] = []
    for o in rows:
        ff = await session.scalar(
            select(Fulfillment)
            .where(Fulfillment.order_id == o.id)
            .order_by(Fulfillment.attempt_no.desc())
            .limit(1)
        )
        base = OrderListOut.model_validate(o)
        if ff:
            base.tracking_code = ff.tracking_code
            base.label_print_url = ff.label_print_url
            base.package_count = ff.package_count
            base.total_weight_grams = ff.total_weight_grams
        out.append(base)
    return out


class PendingOrderCount(BaseModel):
    pending_orders: int


@router.get("/orders/pending-count", response_model=PendingOrderCount)
async def pending_order_count(
    response: Response,
    _staff: User = Depends(require_staff_user),
    session: AsyncSession = Depends(get_db),
) -> PendingOrderCount:
    response.headers["Cache-Control"] = "no-store"
    count = await session.scalar(
        select(func.count()).select_from(Order).where(
            Order.status == "pending", visible(Order.id, "orders")
        )
    )
    return PendingOrderCount(pending_orders=count or 0)


@router.get("/orders/{order_id}", response_model=OrderDetailOut)
async def get_order_detail(
    order_id: UUID,
    _staff: User = Depends(require_staff_user),
    session: AsyncSession = Depends(get_db),
) -> OrderDetailOut:
    order = await session.get(Order, order_id)
    if not order:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Đơn không tồn tại")
    from app.models.commerce import OrderItem

    items = (await session.scalars(select(OrderItem).where(OrderItem.order_id == order_id))).all()
    history = (
        await session.scalars(
            select(OrderStatusHistory)
            .where(OrderStatusHistory.order_id == order_id)
            .order_by(OrderStatusHistory.created_at.desc())
        )
    ).all()
    ff = await session.scalar(
        select(Fulfillment)
        .where(Fulfillment.order_id == order_id)
        .order_by(Fulfillment.attempt_no.desc())
        .limit(1)
    )
    base = OrderOut.from_order(order, list(items))
    detail = OrderDetailOut(**base.model_dump())
    detail.status_history = [OrderStatusHistoryOut.model_validate(h) for h in history]
    if ff:
        detail.fulfillment = OrderFulfillmentOut.model_validate(ff)
    return detail


@router.post("/orders/{order_id}/ship", response_model=OrderOut)
async def ship_order(
    order_id: UUID,
    body: ShipOrderIn | None = Body(default=None),
    staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> OrderOut:
    order = await session.scalar(
        select(Order).where(Order.id == order_id).with_for_update().execution_options(populate_existing=True)
    )
    if not order:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Đơn không tồn tại")
    if order.status not in ("confirmed", "packed"):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Đơn hàng cần ở bước Đã xác nhận trước khi giao cho vận chuyển.",
        )
    if order.payment_method != "cod" and order.payment_status not in ("paid", "overpaid"):
        raise HTTPException(409, "Đơn hàng cần được xác nhận đủ tiền trước khi giao.")

    tracking = (body.tracking_code or "").strip() if body else ""
    carrier = body.carrier_code if body else "ghn"
    if tracking:
        if not re.fullmatch(r"[A-Za-z0-9_-]{3,100}", tracking):
            raise HTTPException(
                422,
                "Mã vận đơn chỉ gồm chữ, số, dấu gạch ngang (tối thiểu 3 ký tự).",
            )
        duplicate = await session.scalar(
            select(Fulfillment.id).where(
                Fulfillment.tracking_code == tracking,
                Fulfillment.order_id != order_id,
            )
        )
        if duplicate:
            raise HTTPException(409, "Mã vận đơn này đã được dùng cho đơn khác.")
        ff = await session.scalar(
            select(Fulfillment)
            .where(Fulfillment.order_id == order_id)
            .order_by(Fulfillment.attempt_no.desc())
            .limit(1)
        )
        if ff:
            ff.carrier_code = carrier
            ff.tracking_code = tracking
            ff.internal_status = "in_transit"
        else:
            session.add(
                Fulfillment(
                    order_id=order_id,
                    carrier_code=carrier,
                    tracking_code=tracking,
                    total_weight_grams=500,
                    package_count=1,
                    cod_amount=order.total_amount if order.payment_method == "cod" else 0,
                    internal_status="in_transit",
                    attempt_no=1,
                )
            )
    else:
        ff = await session.scalar(
            select(Fulfillment)
            .where(Fulfillment.order_id == order_id)
            .order_by(Fulfillment.attempt_no.desc())
            .limit(1)
        )
        if ff:
            ff.internal_status = "in_transit"

    ship_note = (
        f"Đã giao cho vận chuyển ({carrier}: {tracking})"
        if tracking
        else "Đã giao cho vận chuyển"
    )
    await transition_order(
        session,
        order_id,
        from_status=order.status,
        to_status="shipped",
        actor_type="staff",
        actor_user_id=staff.id,
        note=ship_note,
    )
    await deduct_on_pack(session, order_id)
    await session.refresh(order)
    from app.models.commerce import OrderItem

    items = (await session.scalars(select(OrderItem).where(OrderItem.order_id == order_id))).all()
    result = OrderOut.from_order(order, list(items))
    await session.commit()
    return result


class ManualDeliveryIn(BaseModel):
    note: str = Field(default="", max_length=500)


@router.post("/orders/{order_id}/delivered", response_model=OrderOut)
async def confirm_manual_delivery(
    order_id: UUID,
    body: ManualDeliveryIn | None = Body(default=None),
    staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> OrderOut:
    order = await session.scalar(
        select(Order).where(Order.id == order_id).with_for_update().execution_options(populate_existing=True)
    )
    if not order:
        raise HTTPException(404, "Đơn không tồn tại.")
    if order.status != "shipped":
        raise HTTPException(409, "Chỉ hoàn thành đơn đang ở bước Đã giao cho vận chuyển.")
    cleaned_note = (body.note if body else "").strip()
    delivery_note = (
        f"Hoàn thành đơn hàng: {cleaned_note}"
        if cleaned_note
        else "Hoàn thành đơn hàng"
    )
    await transition_order(
        session, order_id, "shipped", "delivered", "staff", staff.id, note=delivery_note
    )
    await session.refresh(order)
    ff = await session.scalar(
        select(Fulfillment)
        .where(Fulfillment.order_id == order_id)
        .order_by(Fulfillment.attempt_no.desc())
        .limit(1)
    )
    if ff:
        ff.internal_status = "delivered"

    if order.payment_method == "cod" and order.payment_status not in ("paid", "overpaid"):
        now = datetime.now(UTC)
        existing_pay = await session.scalar(
            select(Payment).where(Payment.idempotency_key == f"manual-cod-{order.id}")
        )
        if not existing_pay:
            session.add(
                Payment(
                    order_id=order.id,
                    provider="manual_cod",
                    transaction_type="charge",
                    idempotency_key=f"manual-cod-{order.id}",
                    expected_amount=order.total_amount,
                    actual_amount=order.total_amount,
                    status="succeeded",
                    paid_at=now,
                    raw_response={
                        "note": cleaned_note or "Hoàn thành đơn COD",
                        "recorded_by": str(staff.id),
                    },
                )
            )
        order.payment_status = "paid"
        if ff:
            ff.cod_reconciled = True
            ff.cod_reconciled_at = now

    from app.models.commerce import OrderItem

    items = (await session.scalars(select(OrderItem).where(OrderItem.order_id == order_id))).all()
    result = OrderOut.from_order(order, list(items))
    await session.commit()
    return result


@router.post("/orders/{order_id}/manual-shipment", status_code=201)
async def manual_shipment(order_id: UUID, body: ManualShipmentIn, staff: User = Depends(require_warehouse_or_owner), session: AsyncSession = Depends(get_db)):
    order = await session.scalar(select(Order).where(Order.id == order_id).with_for_update())
    if not order or order.status not in ("confirmed", "packed"):
        raise HTTPException(409, "Đơn hàng chưa sẵn sàng ghi nhận vận đơn.")
    existing = await session.scalar(select(Fulfillment).where(Fulfillment.order_id == order_id).limit(1))
    if existing:
        raise HTTPException(409, "Đơn đã có vận đơn. Vui lòng kiểm tra trước khi tạo lại.")
    duplicate = await session.scalar(select(Fulfillment.id).where(Fulfillment.tracking_code == body.tracking_code))
    if duplicate:
        raise HTTPException(409, "Mã vận đơn này đã được dùng cho đơn khác.")
    shipment = Fulfillment(order_id=order_id, carrier_code=body.carrier_code, tracking_code=body.tracking_code,
        total_weight_grams=body.total_weight_grams, package_count=body.package_count,
        cod_amount=order.total_amount if order.payment_method == "cod" else 0,
        internal_status="ready_to_pick", attempt_no=1)
    session.add(shipment)
    session.add(OrderStatusHistory(order_id=order_id, from_status=order.status, to_status=order.status,
        actor_user_id=staff.id, actor_type="staff", note=f"Ghi nhận vận đơn {body.carrier_code}: {body.tracking_code}"))
    await session.flush()
    return {"id": str(shipment.id), "tracking_code": shipment.tracking_code}


@router.get("/lots")
async def list_lots(
    variant_id: UUID | None = None,
    sku_id: UUID | None = None,
    archived_only: bool = Query(default=False),
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    stmt = select(InventoryLot, WarehouseSku).join(
        WarehouseSku, InventoryLot.sku_id == WarehouseSku.id
    )
    if archived_only:
        stmt = stmt.where(
            archived(InventoryLot.id, "lots") | archived(InventoryLot.sku_id, "skus")
        )
    else:
        stmt = stmt.where(
            visible(InventoryLot.id, "lots"),
            visible(InventoryLot.sku_id, "skus"),
        )
    stmt = stmt.order_by(InventoryLot.received_date.desc().nulls_last(), InventoryLot.created_at.desc())
    if variant_id:
        stmt = stmt.where(InventoryLot.variant_id == variant_id)
    if sku_id:
        stmt = stmt.where(InventoryLot.sku_id == sku_id)
    rows = (await session.execute(stmt)).all()

    lot_archive_at: dict[UUID, datetime] = {}
    sku_archive_at: dict[UUID, datetime] = {}
    if archived_only and rows:
        arch_rows = (
            await session.scalars(
                select(AdminArchive).where(AdminArchive.resource_kind.in_(["lots", "skus"]))
            )
        ).all()
        for ar in arch_rows:
            if ar.resource_kind == "lots":
                lot_archive_at[ar.resource_id] = ar.created_at
            elif ar.resource_kind == "skus":
                sku_archive_at[ar.resource_id] = ar.created_at

    tz = ZoneInfo("Asia/Ho_Chi_Minh")
    result: list[dict] = []
    for lot, sku in rows:
        received_d = lot.received_date or lot.created_at.astimezone(tz).date()
        lot_arch = lot_archive_at.get(lot.id)
        sku_arch = sku_archive_at.get(lot.sku_id)
        arch_at = lot_arch or sku_arch
        result.append(
            {
                "id": str(lot.id),
                "variant_id": str(lot.variant_id) if lot.variant_id else None,
                "sku_id": str(sku.id),
                "sku": sku.sku,
                "sku_name": sku.name,
                "unit": sku.unit,
                "lot_no": lot.lot_no,
                "qty_on_hand": lot.qty_on_hand,
                "qty_reserved": lot.qty_reserved,
                "available": lot.qty_on_hand - lot.qty_reserved,
                "expiry_date": lot.expiry_date.isoformat() if lot.expiry_date else None,
                "received_date": received_d.isoformat(),
                "created_at": lot.created_at.isoformat(),
                "status": lot.status,
                "receipt_id": str(lot.receipt_id) if lot.receipt_id else None,
                "is_archived": lot.id in lot_archive_at,
                "sku_archived": lot.sku_id in sku_archive_at,
                "archived_at": arch_at.isoformat() if arch_at else None,
            }
        )
    return result


async def _next_lot_no(session: AsyncSession, sku_id: UUID, prefix: str = "LOT") -> str:
    today = datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date()
    base = f"{prefix}-{today:%Y%m%d}"
    existing = (
        await session.scalars(
            select(InventoryLot.lot_no).where(InventoryLot.lot_no.like(f"{base}-%"))
        )
    ).all()
    used = set(existing)
    seq = len(used) + 1
    while True:
        candidate = f"{base}-{seq:03d}"
        if candidate not in used:
            clash = await session.scalar(
                select(InventoryLot.id).where(
                    InventoryLot.sku_id == sku_id,
                    InventoryLot.lot_no == candidate,
                )
            )
            if not clash:
                return candidate
        seq += 1


async def _validate_lot_item(
    session: AsyncSession, item: ReceiptItemIn
) -> tuple[WarehouseSku, ProductVariant | None]:
    """Resolve a receipt item to (warehouse SKU, linked variant) and validate dates."""
    sku: WarehouseSku | None = None
    if item.sku_id:
        sku = await session.get(WarehouseSku, item.sku_id)
        if not sku:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy SKU kho.")
    elif item.variant_id:
        variant = await session.get(ProductVariant, item.variant_id)
        if not variant:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy mẫu sản phẩm.")
        if not variant.warehouse_sku_id:
            raise HTTPException(
                409,
                f"Mẫu {variant.sku} chưa liên kết SKU kho. Liên kết ở trang Sản phẩm hoặc nhập theo SKU.",
            )
        sku = await session.get(WarehouseSku, variant.warehouse_sku_id)
    if not sku:
        raise HTTPException(422, "Cần chọn SKU kho cho dòng nhập.")
    if await session.get(AdminArchive, ("skus", sku.id)):
        raise HTTPException(
            409,
            f"SKU {sku.sku} đang nằm trong mục đã xóa. Hãy khôi phục trước khi nhập hàng.",
        )

    linked_variant = await session.scalar(
        select(ProductVariant).where(ProductVariant.warehouse_sku_id == sku.id)
    )
    product = (
        await session.get(Product, linked_variant.product_id) if linked_variant else None
    )
    today = datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date()
    if product and product.has_expiry and item.expiry_date is None:
        raise HTTPException(422, f"SKU {sku.sku}: sản phẩm này cần có hạn sử dụng khi nhập lô.")
    if item.expiry_date and item.expiry_date <= today:
        raise HTTPException(422, f"SKU {sku.sku}: không thể nhập lô hàng đã hết hạn để bán.")
    if item.manufactured_date and item.expiry_date and item.manufactured_date >= item.expiry_date:
        raise HTTPException(422, f"SKU {sku.sku}: ngày sản xuất cần trước hạn sử dụng.")
    return sku, linked_variant


@router.post("/lots", status_code=status.HTTP_201_CREATED)
async def create_lot(
    body: LotCreateIn,
    staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    item = ReceiptItemIn(**body.model_dump())
    sku, variant = await _validate_lot_item(session, item)
    lot_no = (body.lot_no or "").strip() or await _next_lot_no(session, sku.id)
    if variant:
        await session.execute(select(ProductVariant.id).where(ProductVariant.id == variant.id).with_for_update(key_share=True))
    today = datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date()

    lot = InventoryLot(
        sku_id=sku.id,
        variant_id=variant.id if variant else None,
        lot_no=lot_no,
        manufactured_date=body.manufactured_date,
        expiry_date=body.expiry_date,
        received_date=body.received_date or today,
        unit_cost=body.unit_cost,
        qty_initial=body.qty,
        qty_on_hand=body.qty,
        qty_reserved=0,
        status="active",
        note=body.note,
    )
    session.add(lot)
    await session.flush()

    session.add(
        StockMovement(
            lot_id=lot.id,
            qty_delta=body.qty,
            reason="lot_import",
            ref_type="lot",
            ref_id=lot.id,
            actor_user_id=staff.id,
            note=body.note or "Lot import",
        )
    )
    if variant:
        await _refresh_variant_cache(session, variant.id)
    await session.commit()
    return {"id": str(lot.id), "lot_no": lot.lot_no}


@router.get("/stock-receipts")
async def list_stock_receipts(
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    rows = (
        await session.execute(
            text("""
                SELECT sr.id, sr.receipt_no, sr.supplier_name, sr.note, sr.created_at,
                       COUNT(il.id) AS lot_count,
                       COALESCE(SUM(il.qty_initial), 0) AS total_qty,
                       COALESCE(SUM(il.qty_initial * il.unit_cost), 0) AS total_value
                FROM stock_receipts sr
                LEFT JOIN inventory_lots il ON il.receipt_id = sr.id
                GROUP BY sr.id
                ORDER BY sr.created_at DESC
                LIMIT 200
            """)
        )
    ).mappings().all()
    return [
        {
            "id": str(r["id"]),
            "receipt_no": r["receipt_no"],
            "supplier_name": r["supplier_name"],
            "note": r["note"],
            "created_at": r["created_at"].isoformat(),
            "lot_count": int(r["lot_count"]),
            "total_qty": int(r["total_qty"]),
            "total_value": int(r["total_value"]),
        }
        for r in rows
    ]


@router.get("/stock-receipts/{receipt_id}")
async def get_stock_receipt(
    receipt_id: UUID,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict:
    receipt = await session.get(StockReceipt, receipt_id)
    if not receipt:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy phiếu nhập.")
    rows = (
        await session.execute(
            select(InventoryLot, WarehouseSku)
            .join(WarehouseSku, InventoryLot.sku_id == WarehouseSku.id)
            .where(InventoryLot.receipt_id == receipt_id)
            .order_by(InventoryLot.created_at.asc())
        )
    ).all()
    archived_lots: set[UUID] = set()
    archived_skus: set[UUID] = set()
    if rows:
        arch_rows = (
            await session.scalars(
                select(AdminArchive).where(AdminArchive.resource_kind.in_(["lots", "skus"]))
            )
        ).all()
        for ar in arch_rows:
            if ar.resource_kind == "lots":
                archived_lots.add(ar.resource_id)
            elif ar.resource_kind == "skus":
                archived_skus.add(ar.resource_id)
    tz = ZoneInfo("Asia/Ho_Chi_Minh")
    return {
        "id": str(receipt.id),
        "receipt_no": receipt.receipt_no,
        "supplier_name": receipt.supplier_name,
        "note": receipt.note,
        "created_at": receipt.created_at.isoformat(),
        "lots": [
            {
                "id": str(lot.id),
                "variant_id": str(lot.variant_id) if lot.variant_id else None,
                "sku_id": str(sku.id),
                "sku": sku.sku,
                "sku_name": sku.name,
                "unit": sku.unit,
                "lot_no": lot.lot_no,
                "qty_initial": lot.qty_initial,
                "qty_on_hand": lot.qty_on_hand,
                "unit_cost": lot.unit_cost,
                "expiry_date": lot.expiry_date.isoformat() if lot.expiry_date else None,
                "received_date": (lot.received_date or lot.created_at.astimezone(tz).date()).isoformat(),
                "status": lot.status,
                "is_archived": (lot.id in archived_lots) or (lot.sku_id in archived_skus),
            }
            for lot, sku in rows
        ],
    }


@router.post("/stock-receipts", status_code=status.HTTP_201_CREATED)
async def create_stock_receipt(
    body: StockReceiptCreateIn,
    staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    today = datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date()
    base = f"PN-{today:%Y%m%d}"
    count = await session.scalar(
        select(func.count(StockReceipt.id)).where(StockReceipt.receipt_no.like(f"{base}-%"))
    )
    receipt_no = f"{base}-{int(count or 0) + 1:03d}"

    receipt = StockReceipt(
        receipt_no=receipt_no,
        supplier_name=(body.supplier_name or "").strip() or None,
        note=(body.note or "").strip() or None,
        created_by=staff.id,
    )
    session.add(receipt)
    await session.flush()

    touched_variants: set[UUID] = set()
    for item in body.items:
        sku, variant = await _validate_lot_item(session, item)
        lot_no = (item.lot_no or "").strip() or await _next_lot_no(session, sku.id)
        if variant:
            await session.execute(
                select(ProductVariant.id)
                .where(ProductVariant.id == variant.id)
                .with_for_update(key_share=True)
            )
        lot = InventoryLot(
            sku_id=sku.id,
            variant_id=variant.id if variant else None,
            lot_no=lot_no,
            receipt_id=receipt.id,
            manufactured_date=item.manufactured_date,
            expiry_date=item.expiry_date,
            received_date=item.received_date or today,
            unit_cost=item.unit_cost,
            qty_initial=item.qty,
            qty_on_hand=item.qty,
            qty_reserved=0,
            status="active",
            note=item.note,
        )
        session.add(lot)
        await session.flush()
        session.add(
            StockMovement(
                lot_id=lot.id,
                qty_delta=item.qty,
                reason="lot_import",
                ref_type="stock_receipt",
                ref_id=receipt.id,
                actor_user_id=staff.id,
                note=item.note or f"Nhập theo phiếu {receipt_no}",
            )
        )
        if variant:
            touched_variants.add(variant.id)

    for vid in touched_variants:
        await _refresh_variant_cache(session, vid)
    await session.commit()
    return {"id": str(receipt.id), "receipt_no": receipt.receipt_no}


@router.get("/warehouse-skus")
async def list_warehouse_skus(
    unlinked: bool = Query(default=False),
    archived_only: bool = Query(default=False),
    q: str | None = Query(default=None),
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    params: dict[str, Any] = {}
    if archived_only:
        sql = """
            SELECT ws.id, ws.sku, ws.name, ws.unit, ws.note, ws.created_at,
                   pv.id AS variant_id, p.name AS product_name, pv.title AS variant_title,
                   COALESCE(SUM(il.qty_on_hand), 0) AS on_hand,
                   COALESCE(SUM(il.qty_reserved), 0) AS reserved,
                   MAX(COALESCE(il.received_date, (il.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)) AS latest_received_date,
                   COUNT(il.id) AS lot_count,
                   aa.created_at AS archived_at
            FROM warehouse_skus ws
            JOIN admin_archives aa ON aa.resource_kind = 'skus' AND aa.resource_id = ws.id
            LEFT JOIN product_variants pv ON pv.warehouse_sku_id = ws.id
            LEFT JOIN products p ON p.id = pv.product_id
            LEFT JOIN inventory_lots il
              ON il.sku_id = ws.id
             AND NOT EXISTS (
                 SELECT 1 FROM admin_archives aal
                 WHERE aal.resource_kind = 'lots' AND aal.resource_id = il.id
             )
            WHERE 1=1
        """
    else:
        sql = """
            SELECT ws.id, ws.sku, ws.name, ws.unit, ws.note, ws.created_at,
                   pv.id AS variant_id, p.name AS product_name, pv.title AS variant_title,
                   COALESCE(SUM(il.qty_on_hand), 0) AS on_hand,
                   COALESCE(SUM(il.qty_reserved), 0) AS reserved,
                   MAX(COALESCE(il.received_date, (il.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)) AS latest_received_date,
                   COUNT(il.id) AS lot_count,
                   NULL::timestamptz AS archived_at
            FROM warehouse_skus ws
            LEFT JOIN product_variants pv ON pv.warehouse_sku_id = ws.id
            LEFT JOIN products p ON p.id = pv.product_id
            LEFT JOIN inventory_lots il
              ON il.sku_id = ws.id
             AND il.status <> 'locked'
             AND NOT EXISTS (
                 SELECT 1 FROM admin_archives aal
                 WHERE aal.resource_kind = 'lots' AND aal.resource_id = il.id
             )
            WHERE NOT EXISTS (
                SELECT 1 FROM admin_archives aa
                WHERE aa.resource_kind = 'skus' AND aa.resource_id = ws.id
            )
        """
    if unlinked:
        sql += " AND pv.id IS NULL"
    if q:
        sql += " AND (ws.sku ILIKE :q OR ws.name ILIKE :q)"
        params["q"] = f"%{q.strip()}%"
    if archived_only:
        sql += " GROUP BY ws.id, pv.id, p.name, pv.title, aa.created_at ORDER BY aa.created_at DESC LIMIT 500"
    else:
        sql += " GROUP BY ws.id, pv.id, p.name, pv.title ORDER BY ws.created_at DESC LIMIT 500"
    rows = (await session.execute(text(sql), params)).mappings().all()
    return [
        {
            "id": str(r["id"]),
            "sku": r["sku"],
            "name": r["name"],
            "unit": r["unit"],
            "note": r["note"],
            "created_at": r["created_at"].isoformat(),
            "variant_id": str(r["variant_id"]) if r["variant_id"] else None,
            "product_name": r["product_name"],
            "variant_title": r["variant_title"],
            "on_hand": int(r["on_hand"]),
            "reserved": int(r["reserved"]),
            "latest_received_date": (
                r["latest_received_date"].isoformat() if r["latest_received_date"] else None
            ),
            "lot_count": int(r["lot_count"]),
            "is_archived": archived_only,
            "archived_at": r["archived_at"].isoformat() if r["archived_at"] else None,
        }
        for r in rows
    ]


@router.post("/warehouse-skus", status_code=status.HTTP_201_CREATED)
async def create_warehouse_sku(
    body: WarehouseSkuCreateIn,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    code = body.sku.strip().upper()
    existing = await session.scalar(
        select(WarehouseSku.id).where(func.upper(WarehouseSku.sku) == code)
    )
    if existing:
        if await session.get(AdminArchive, ("skus", existing)):
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail=f"Mã SKU {code} đã nằm trong mục Đã xóa. Bạn có thể khôi phục ở tab Tồn kho → Đã xóa.",
            )
        raise HTTPException(status.HTTP_409_CONFLICT, detail=f"Mã SKU {code} đã tồn tại trong kho.")
    sku = WarehouseSku(
        sku=code,
        name=body.name.strip(),
        unit=body.unit.strip() or "cái",
        note=(body.note or "").strip() or None,
    )
    session.add(sku)
    await session.commit()
    return {"id": str(sku.id), "sku": sku.sku}


@router.patch("/warehouse-skus/{sku_id}")
async def update_warehouse_sku(
    sku_id: UUID,
    body: WarehouseSkuUpdateIn,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    sku = await get_sku_or_404(session, sku_id)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(sku, field, value.strip() if isinstance(value, str) else value)
    await session.commit()
    return {"id": str(sku.id), "sku": sku.sku}


@router.post("/variants/{variant_id}/link-sku")
async def link_variant_to_sku(
    variant_id: UUID,
    body: VariantLinkSkuIn,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    variant = await session.get(ProductVariant, variant_id)
    if not variant:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy mẫu sản phẩm.")
    sku = await get_sku_or_404(session, body.warehouse_sku_id)
    await link_variant_sku(session, variant, sku)
    await session.commit()
    return {"variant_id": str(variant.id), "warehouse_sku_id": str(sku.id)}


@router.post("/variants/{variant_id}/unlink-sku")
async def unlink_variant_from_sku(
    variant_id: UUID,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    variant = await session.get(ProductVariant, variant_id)
    if not variant:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy mẫu sản phẩm.")
    await unlink_variant_sku(session, variant)
    await session.commit()
    return {"variant_id": str(variant.id), "warehouse_sku_id": None}


@router.get("/stock-movements", response_model=list[StockMovementOut])
async def list_stock_movements(
    lot_id: UUID | None = Query(default=None),
    variant_id: UUID | None = Query(default=None),
    reason: str | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    limit: int = Query(default=100, le=500),
    offset: int = Query(default=0, ge=0),
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> list[StockMovementOut]:
    sql = """
        SELECT
            sm.id,
            sm.lot_id,
            il.variant_id,
            il.sku_id,
            ws.sku AS sku_code,
            ws.name AS sku_name,
            il.lot_no,
            sm.qty_delta,
            sm.reason,
            sm.ref_type,
            sm.ref_id,
            sm.actor_user_id,
            sm.note,
            sm.created_at
        FROM stock_movements sm
        JOIN inventory_lots il ON il.id = sm.lot_id
        JOIN warehouse_skus ws ON ws.id = il.sku_id
        WHERE 1=1
    """
    params: dict[str, Any] = {}
    if lot_id:
        sql += " AND sm.lot_id = :lot_id"
        params["lot_id"] = lot_id
    if variant_id:
        sql += " AND il.variant_id = :variant_id"
        params["variant_id"] = variant_id
    if reason:
        sql += " AND sm.reason = :reason"
        params["reason"] = reason
    if date_from:
        sql += " AND sm.created_at >= :date_from"
        params["date_from"] = datetime.combine(date_from, datetime.min.time(), tzinfo=UTC)
    if date_to:
        sql += " AND sm.created_at <= :date_to"
        params["date_to"] = datetime.combine(date_to, datetime.max.time(), tzinfo=UTC)
    sql += " ORDER BY sm.created_at DESC LIMIT :limit OFFSET :offset"
    params["limit"] = limit
    params["offset"] = offset

    rows = (await session.execute(text(sql), params)).mappings().all()
    return [
        StockMovementOut(
            id=r["id"],
            lot_id=r["lot_id"],
            variant_id=r["variant_id"],
            sku_id=r["sku_id"],
            sku=r["sku_code"],
            sku_name=r["sku_name"],
            lot_no=r["lot_no"],
            qty_delta=r["qty_delta"],
            reason=r["reason"],
            ref_type=r["ref_type"],
            ref_id=r["ref_id"],
            actor_user_id=r["actor_user_id"],
            note=r["note"],
            created_at=r["created_at"],
        )
        for r in rows
    ]


@router.post("/stock/adjust")
async def adjust_stock(
    body: StockAdjustIn,
    staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    lot = await session.get(InventoryLot, body.lot_id)
    if not lot:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy lô hàng.")
    if (
        lot.status == "locked"
        or await session.get(AdminArchive, ("lots", lot.id))
        or await session.get(AdminArchive, ("skus", lot.sku_id))
    ):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Lô hàng đang nằm trong mục đã xóa/khóa. Hãy khôi phục trước khi điều chỉnh.",
        )
    if not body.note or not body.note.strip():
        raise HTTPException(422, "Vui lòng ghi lý do điều chỉnh kho.")
    if lot.variant_id:
        await session.execute(select(ProductVariant.id).where(ProductVariant.id == lot.variant_id).with_for_update(key_share=True))
    lot = await session.scalar(select(InventoryLot).where(InventoryLot.id == body.lot_id).with_for_update().execution_options(populate_existing=True))

    new_on_hand = lot.qty_on_hand + body.qty_delta
    if new_on_hand < lot.qty_reserved:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Số lượng còn lại không thể thấp hơn số đã giữ cho đơn hàng.")
    if new_on_hand < 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Số lượng điều chỉnh không hợp lệ.")

    lot.qty_on_hand = new_on_hand
    lot.status = "depleted" if new_on_hand == 0 else "active"
    session.add(
        StockMovement(
            lot_id=lot.id,
            qty_delta=body.qty_delta,
            reason=body.reason,
            ref_type="adjustment",
            actor_user_id=staff.id,
            note=body.note,
        )
    )
    await session.flush()
    if lot.variant_id:
        await _refresh_variant_cache(session, lot.variant_id)
    await session.commit()
    return {"status": "ok", "lot_id": str(lot.id)}


@router.get("/promotions", response_model=list[dict])
async def list_promotions(
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    promos = (await session.scalars(select(Promotion).where(visible(Promotion.id, "promotions")).order_by(Promotion.created_at.desc()))).all()
    return [
        {
            "id": str(p.id),
            "code": p.code,
            "description": p.description,
            "discount_type": p.discount_type,
            "discount_value": p.discount_value,
            "used_count": p.used_count,
            "usage_limit": p.usage_limit,
            "is_active": p.is_active,
            "starts_at": p.starts_at.isoformat(),
            "expires_at": p.expires_at.isoformat(),
        }
        for p in promos
    ]


@router.post("/promotions", status_code=status.HTTP_201_CREATED)
async def create_promotion(
    body: PromotionCreateIn,
    _owner: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    promo = Promotion(
        code=body.code.upper().strip(),
        description=body.description,
        discount_type=body.discount_type,
        discount_value=body.discount_value,
        max_discount_amount=body.max_discount_amount,
        min_order_subtotal=body.min_order_subtotal,
        usage_limit=body.usage_limit,
        usage_limit_per_user=body.usage_limit_per_user,
        starts_at=body.starts_at,
        expires_at=body.expires_at,
        is_active=True,
    )
    session.add(promo)
    await session.flush()
    await session.commit()
    return {"id": str(promo.id), "code": promo.code}


@router.patch("/promotions/{promotion_id}")
async def update_promotion(
    promotion_id: UUID,
    body: PromotionUpdateIn,
    _owner: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict:
    promo = await session.get(Promotion, promotion_id)
    if not promo:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy chương trình khuyến mãi.")
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(promo, k, v)
    await session.flush()
    return {
        "id": str(promo.id),
        "code": promo.code,
        "is_active": promo.is_active,
        "starts_at": promo.starts_at.isoformat(),
        "expires_at": promo.expires_at.isoformat(),
    }


@router.get("/reviews")
async def list_reviews(
    pending_only: bool = Query(default=False),
    _staff: User = Depends(require_cskh_or_owner),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    stmt = (
        select(Review, Product.name)
        .outerjoin(Product, Product.id == Review.product_id)
        .order_by(Review.created_at.desc())
        .limit(100)
    )
    if pending_only:
        stmt = stmt.where(Review.is_approved.is_(False))
    rows = (await session.execute(stmt)).all()
    return [
        {
            "id": str(r.id),
            "product_id": str(r.product_id),
            "product_name": pname,
            "reviewer_name": r.reviewer_name,
            "rating": r.rating,
            "content": r.content,
            "is_approved": r.is_approved,
            "created_at": r.created_at.isoformat(),
        }
        for r, pname in rows
    ]


@router.post("/reviews/{review_id}/approve")
async def approve_review(
    review_id: UUID,
    body: ReviewApproveIn,
    staff: User = Depends(require_cskh_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict:
    review = await session.get(Review, review_id)
    if not review:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy đánh giá.")
    if not body.approve:
        await session.delete(review)
        await session.flush()
        await session.commit()
        return {"id": str(review_id), "is_approved": False, "deleted": True}
    review.is_approved = True
    review.approved_by = staff.id
    await session.flush()
    await session.commit()
    return {"id": str(review.id), "is_approved": True}


@router.get("/reports/drift")
async def drift_report(
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict:
    """Compare Σ stock_movements vs inventory_lots.qty_on_hand per lot."""
    rows = (
        await session.execute(
            text(f"""
                SELECT * FROM (
                    {LOT_BALANCES_SQL}
                ) t
                ORDER BY ABS(qty_on_hand - movements_sum) DESC, lot_no
            """)
        )
    ).mappings().all()

    lots = []
    drift_count = 0
    for r in rows:
        drift = int(r["qty_on_hand"]) - int(r["movements_sum"])
        if drift != 0:
            drift_count += 1
        movements_sum = int(r["movements_sum"])
        if movements_sum == 0:
            hint = "Lô chưa có bút toán nào trong sổ — có thể được nhập trước khi áp dụng sổ kho."
        elif drift > 0:
            hint = "Tồn thực tế nhiều hơn sổ. Kiểm tra bút toán nhập hoặc điều chỉnh tăng bị thiếu."
        else:
            hint = "Tồn thực tế ít hơn sổ. Kiểm tra xuất đơn hoặc điều chỉnh giảm chưa được ghi."
        lots.append(
            {
                "lot_id": str(r["lot_id"]),
                "lot_no": r["lot_no"],
                "variant_id": str(r["variant_id"]) if r["variant_id"] else None,
                "sku_id": str(r["sku_id"]),
                "sku": r["sku_code"],
                "sku_name": r["sku_name"],
                "qty_on_hand": int(r["qty_on_hand"]),
                "movements_sum": movements_sum,
                "drift": drift,
                "hint": hint,
                "last_reason": r["last_reason"],
                "last_note": r["last_note"],
                "last_at": (
                    r["last_at"].isoformat()
                    if isinstance(r["last_at"], datetime)
                    else (str(r["last_at"]) if r["last_at"] else None)
                ),
            }
        )
    return {
        "checked_at": datetime.now(UTC).isoformat(),
        "lot_count": len(lots),
        "drift_count": drift_count,
        "lots": lots,
    }
