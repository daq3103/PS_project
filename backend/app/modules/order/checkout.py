"""Checkout orchestration: idempotency, FEFO, COD/VietQR paths."""

from __future__ import annotations

import json
import secrets
import string
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.address import delivery_address_error
from app.core.security import hash_token
from app.models.catalog import Product, ProductVariant
from app.models.commerce import CartItem, Order, OrderItem
from app.models.fulfillment import Payment
from app.models.operations import CheckoutQuote
from app.models.user import CustomerAddress, User
from app.modules.cart import service as cart_service
from app.modules.catalog.combo_utils import (
    ComponentSpec,
    compute_combo_unit_weight_grams,
    expand_checkout_line,
    load_combo_specs_map,
    validate_combo_print_texts,
    validate_product_print_text,
)
from app.modules.catalog.free_shipping import regional_minimum
from app.modules.inventory.fefo_service import allocate_inventory_fefo
from app.modules.order.pricing import allocate_discount, fingerprint
from app.modules.order.schemas import CheckoutItemIn, CheckoutRequest, OrderOut
from app.modules.promotion import service as promo_service

_INSUFFICIENT_STOCK = "Không đủ tồn kho cho một hoặc nhiều sản phẩm"


@dataclass
class ResolvedLine:
    variant: ProductVariant
    product: Product
    qty: int
    raw_print_text: str | None = None
    raw_combo_print_texts: dict[str, str] | None = None
    print_text: str | None = None
    combo_print_texts: dict[str, str] | None = None
    components: list[ComponentSpec] = field(default_factory=list)


def _gen_order_code() -> str:
    alphabet = string.ascii_uppercase + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(10))


def _validate_line_print_and_combo(line: ResolvedLine) -> None:
    if getattr(line.product, "is_combo", False):
        if not line.components:
            raise HTTPException(status.HTTP_409_CONFLICT, detail=_INSUFFICIENT_STOCK)
        for comp in line.components:
            if not comp.variant_is_active or not comp.product_is_active:
                raise HTTPException(status.HTTP_409_CONFLICT, detail=_INSUFFICIENT_STOCK)
        line.print_text = None
        line.combo_print_texts = validate_combo_print_texts(
            line.components, line.raw_combo_print_texts, line.raw_print_text
        )
    else:
        line.combo_print_texts = None
        line.print_text = validate_product_print_text(
            line.raw_print_text,
            requires_print_text=bool(getattr(line.product, "requires_print_text", False)),
            max_length=int(getattr(line.product, "print_text_max_length", 30) or 30),
        )


async def _resolve_line_items(
    session: AsyncSession,
    *,
    user_id: UUID | None,
    guest_token: str | None,
    body_items: list[CheckoutItemIn] | None,
) -> list[ResolvedLine]:
    raw_lines: list[ResolvedLine] = []

    if body_items:
        per_variant_total: dict[UUID, int] = {}
        for bi in body_items:
            per_variant_total[bi.variant_id] = per_variant_total.get(bi.variant_id, 0) + bi.qty
            if per_variant_total[bi.variant_id] > 99:
                raise HTTPException(422, "Mỗi mẫu sản phẩm được đặt tối đa 99 món trong một đơn.")
            variant = await session.get(ProductVariant, bi.variant_id)
            if not variant or not variant.is_active:
                raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Biến thể không tồn tại")
            product = await session.get(Product, variant.product_id)
            if not product or product.status != "active":
                raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Sản phẩm không còn bán")
            raw_lines.append(
                ResolvedLine(
                    variant=variant,
                    product=product,
                    qty=bi.qty,
                    raw_print_text=bi.print_text,
                    raw_combo_print_texts=bi.combo_print_texts,
                )
            )
    else:
        cart, _ = await cart_service._get_or_create_cart(
            session, user_id=user_id, guest_token=guest_token
        )
        cart_rows = (
            await session.execute(
                select(CartItem, ProductVariant, Product)
                .join(ProductVariant, ProductVariant.id == CartItem.variant_id)
                .join(Product, Product.id == ProductVariant.product_id)
                .where(CartItem.cart_id == cart.id)
                .order_by(CartItem.created_at, CartItem.id)
            )
        ).all()
        if not cart_rows:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Giỏ hàng trống")

        per_variant_total = {}
        for item, variant, product in cart_rows:
            per_variant_total[variant.id] = per_variant_total.get(variant.id, 0) + item.qty
            if item.qty > 99 or per_variant_total[variant.id] > 99:
                raise HTTPException(
                    422, "Mỗi mẫu sản phẩm được đặt tối đa 99 món. Vui lòng sửa lại giỏ hàng."
                )
            if not variant.is_active or product.status != "active":
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail=f"Sản phẩm {product.name} không còn khả dụng",
                )
            raw_lines.append(
                ResolvedLine(
                    variant=variant,
                    product=product,
                    qty=item.qty,
                    raw_print_text=item.print_text,
                    raw_combo_print_texts=item.combo_print_texts,
                )
            )

    combo_pids = [line.product.id for line in raw_lines if getattr(line.product, "is_combo", False)]
    specs_map = await load_combo_specs_map(session, combo_pids) if combo_pids else {}
    for line in raw_lines:
        if getattr(line.product, "is_combo", False):
            line.components = specs_map.get(line.product.id, [])
        _validate_line_print_and_combo(line)

    # Merge lines that share the exact same variant and normalized print text(s).
    merged: dict[tuple[str, str, str], ResolvedLine] = {}
    for line in raw_lines:
        key = cart_service.cart_line_key(
            line.variant.id, line.print_text, line.combo_print_texts
        )
        if key in merged:
            merged[key].qty += line.qty
            if merged[key].qty > 99:
                raise HTTPException(422, "Mỗi mẫu sản phẩm được đặt tối đa 99 món trong một đơn.")
        else:
            merged[key] = line

    return [merged[k] for k in sorted(merged.keys())]


async def checkout(
    session: AsyncSession,
    *,
    user_id: UUID | None,
    guest_token: str | None,
    body: CheckoutRequest,
) -> tuple[OrderOut, list[str]]:
    """Returns order + job names to enqueue after commit."""
    request_hash = hash_token(
        json.dumps(
            body.model_dump(mode="json", exclude={"quote_id"}),
            sort_keys=True,
            separators=(",", ":"),
        )
    )
    guest_hash = hash_token(guest_token) if guest_token else None
    if user_id is None and guest_hash is None:
        raise HTTPException(400, "Vui lòng tải lại giỏ hàng trước khi đặt hàng.")
    # Serialize concurrent retries, including the first request before its row exists.
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": body.idempotency_key},
    )
    existing = await session.scalar(
        select(Order).where(Order.idempotency_key == body.idempotency_key)
    )
    if existing:
        same_owner = (
            existing.user_id == user_id
            if user_id is not None
            else existing.user_id is None
            and existing.guest_token_hash is not None
            and secrets.compare_digest(existing.guest_token_hash, guest_hash)
        )
        if not same_owner or existing.request_hash != request_hash:
            raise HTTPException(
                409, "Yêu cầu đặt hàng không còn hợp lệ. Vui lòng kiểm tra lại đơn hàng."
            )
        oi_rows = (
            await session.scalars(select(OrderItem).where(OrderItem.order_id == existing.id))
        ).all()
        return OrderOut.from_order(existing, list(oi_rows)), []

    # One lock order for both explicit-item and cart checkouts: cart, coupon, variants, lots.
    await cart_service._get_or_create_cart(session, user_id=user_id, guest_token=guest_token)
    lines = await _resolve_line_items(
        session, user_id=user_id, guest_token=guest_token, body_items=body.items
    )

    totals, promotion_id, coupon_snapshot = await price_lines(session, lines, body, user_id)

    # Re-read prices and flags under locks compatible with order-item foreign keys.
    variant_ids_to_lock: set[UUID] = set()
    product_ids_to_lock: set[UUID] = set()
    for line in lines:
        variant_ids_to_lock.add(line.variant.id)
        product_ids_to_lock.add(line.product.id)
        for comp in line.components:
            variant_ids_to_lock.add(comp.variant_id)
            product_ids_to_lock.add(comp.product_id)

    for vid in sorted(variant_ids_to_lock, key=str):
        await session.execute(
            select(ProductVariant.id).where(ProductVariant.id == vid).with_for_update(key_share=True)
        )
    for line in lines:
        await session.refresh(line.variant)

    for pid in sorted(product_ids_to_lock, key=str):
        await session.execute(select(Product.id).where(Product.id == pid).with_for_update(read=True))
    for line in lines:
        await session.refresh(line.product)
        if line.product.status != "active":
            raise HTTPException(
                409, "Sản phẩm không còn được bán. Vui lòng kiểm tra lại giỏ hàng."
            )
    if any(not line.variant.is_active for line in lines):
        raise HTTPException(409, "Mẫu sản phẩm không còn được bán.")

    combo_pids = [line.product.id for line in lines if getattr(line.product, "is_combo", False)]
    if combo_pids:
        refreshed_specs = await load_combo_specs_map(session, combo_pids)
        for line in lines:
            if getattr(line.product, "is_combo", False):
                line.components = refreshed_specs.get(line.product.id, [])
    for line in lines:
        _validate_line_print_and_combo(line)

    totals, promotion_id, coupon_snapshot = await price_lines(session, lines, body, user_id)
    discount_amount = totals["discount_amount"]
    total = totals["total_amount"]
    quote = None
    if body.quote_id:
        quote = await session.scalar(
            select(CheckoutQuote).where(CheckoutQuote.id == body.quote_id).with_for_update()
        )
        owner_key = str(user_id) if user_id else hash_token(guest_token)
        if (
            not quote
            or quote.owner_key != owner_key
            or quote.request_hash != fingerprint(body)
            or quote.expires_at <= datetime.now(UTC)
            or quote.order_id is not None
        ):
            raise HTTPException(409, "Báo giá đã hết hiệu lực. Vui lòng kiểm tra lại tổng tiền.")
        if quote.totals != totals or quote.lines != line_snapshot(lines):
            raise HTTPException(
                409, "Giá hoặc giỏ hàng đã thay đổi. Vui lòng xem lại báo giá trước khi đặt."
            )
    else:
        raise HTTPException(422, "Vui lòng xem lại báo giá trước khi đặt hàng.")

    totals.pop("free_shipping_source", None)
    totals.pop("free_shipping_remaining", None)

    order_code = _gen_order_code()
    for _ in range(5):
        clash = await session.scalar(select(Order.id).where(Order.order_code == order_code))
        if not clash:
            break
        order_code = _gen_order_code()

    now = datetime.now(UTC)
    reservation_expires_at = (
        now + timedelta(minutes=15)
        if body.payment_method == "vietqr"
        else now + timedelta(hours=24)
    )
    order = Order(
        order_code=order_code,
        user_id=user_id,
        idempotency_key=body.idempotency_key,
        guest_token_hash=guest_hash if user_id is None else None,
        request_hash=request_hash,
        customer_name=body.customer_name,
        customer_phone=body.customer_phone,
        customer_email=body.customer_email,
        shipping_address=body.shipping_address,
        status="pending",
        payment_method=body.payment_method,
        payment_status="unpaid",
        **totals,
        promotion_id=promotion_id,
        coupon_code_snapshot=coupon_snapshot,
        reservation_expires_at=reservation_expires_at,
        customer_note=body.customer_note,
    )
    session.add(order)
    await session.flush()
    quote.order_id = order.id
    discounts = allocate_discount([line.variant.price * line.qty for line in lines], discount_amount)
    order_items_for_fefo: list[dict] = []
    for line, line_discount in zip(lines, discounts, strict=True):
        expanded = expand_checkout_line(
            product_id=line.product.id,
            variant_id=line.variant.id,
            product_name=line.product.name,
            variant_title=line.variant.title,
            sku=line.variant.sku,
            unit_price=line.variant.price,
            weight_grams=line.variant.weight_grams,
            qty=line.qty,
            discount_amount=line_discount,
            is_combo=bool(getattr(line.product, "is_combo", False)),
            print_text=line.print_text,
            combo_print_texts=line.combo_print_texts,
            components=line.components,
        )
        parent_oi = OrderItem(
            order_id=order.id,
            product_id=expanded["product_id"],
            variant_id=expanded["variant_id"],
            product_name_snapshot=expanded["product_name_snapshot"],
            variant_title_snapshot=expanded["variant_title_snapshot"],
            sku_snapshot=expanded["sku_snapshot"],
            weight_grams_snapshot=expanded["weight_grams_snapshot"],
            qty=expanded["qty"],
            unit_price=expanded["unit_price"],
            line_total=expanded["line_total"],
            discount_amount=expanded["discount_amount"],
            print_text=expanded["print_text"],
            parent_item_id=None,
        )
        session.add(parent_oi)
        await session.flush()
        order_items_for_fefo.append(
            {
                "order_item_id": parent_oi.id,
                "variant_id": parent_oi.variant_id,
                "qty": parent_oi.qty,
                "is_combo": expanded["is_combo"],
            }
        )
        for child_spec in expanded["children"]:
            child_oi = OrderItem(
                order_id=order.id,
                product_id=child_spec["product_id"],
                variant_id=child_spec["variant_id"],
                product_name_snapshot=child_spec["product_name_snapshot"],
                variant_title_snapshot=child_spec["variant_title_snapshot"],
                sku_snapshot=child_spec["sku_snapshot"],
                weight_grams_snapshot=child_spec["weight_grams_snapshot"],
                qty=child_spec["qty"],
                unit_price=child_spec["unit_price"],
                line_total=child_spec["line_total"],
                discount_amount=child_spec["discount_amount"],
                print_text=child_spec["print_text"],
                parent_item_id=parent_oi.id,
            )
            session.add(child_oi)
            await session.flush()
            order_items_for_fefo.append(
                {
                    "order_item_id": child_oi.id,
                    "variant_id": child_oi.variant_id,
                    "qty": child_oi.qty,
                    "is_combo": False,
                    "parent_item_id": parent_oi.id,
                }
            )

    if promotion_id:
        await promo_service.apply_promo_on_checkout(
            session,
            promotion_id=promotion_id,
            order_id=order.id,
            user_id=user_id,
            customer_phone=body.customer_phone,
        )
    await allocate_inventory_fefo(session, order_items_for_fefo)
    jobs = []
    if body.payment_method == "vietqr":
        from app.modules.payment.payos import online_available, online_provider_code

        if not online_available():
            raise HTTPException(
                409, "Thanh toán trực tuyến chưa sẵn sàng. Vui lòng chọn thanh toán khi nhận hàng."
            )
        payment = Payment(
            order_id=order.id,
            provider=online_provider_code(),
            transaction_type="charge",
            idempotency_key=f"pay-{body.idempotency_key}",
            expected_amount=total,
            actual_amount=0,
            status="pending",
        )
        session.add(payment)
        jobs.append(f"create_vietqr_payment:{order.id}")
    await clear_checkout_cart(
        session, user_id=user_id, guest_token=guest_token, direct_items=body.items
    )
    if order.customer_email:
        jobs.append(f"send_order_confirmation_email:{order.id}")
    from app.worker.commerce_outbox import record_job
    from app.worker.order_notifications import SHOP_CHANNELS

    for job in jobs:
        task, oid = job.split(":", 1)
        await record_job(session, task, oid, {"order_id": oid})
    for channel in SHOP_CHANNELS:
        await record_job(
            session,
            "notify_shop_order",
            f"new:{channel}:{order.id}",
            {"order_id": str(order.id), "event": "new", "channel": channel},
        )
    jobs.append(f"notify_shop_order:{order.id}")
    await save_first_checkout_address(session, user_id=user_id, body=body)
    await session.flush()
    await session.refresh(order)
    items = (await session.scalars(select(OrderItem).where(OrderItem.order_id == order.id))).all()
    # Returned names are enqueued on Redis right after commit. The DB rows above remain the fallback if that enqueue fails.
    return OrderOut.from_order(order, list(items)), jobs


async def save_first_checkout_address(
    session: AsyncSession, *, user_id: UUID | None, body: CheckoutRequest
) -> None:
    """Save a first shipping contact with the order, without changing login identity."""
    if user_id is None:
        return
    # Serialize first-address creation for this account, including address-book creation.
    await session.execute(select(User.id).where(User.id == user_id).with_for_update())
    existing = await session.scalar(
        select(CustomerAddress.id).where(CustomerAddress.user_id == user_id).limit(1)
    )
    if existing is not None:
        return
    shipping = body.shipping_address
    full_address = str(shipping.get("full_address") or "").strip() or ", ".join(
        str(shipping.get(key) or "").strip()
        for key in ("street", "ward", "district", "province")
        if shipping.get(key)
    )
    session.add(
        CustomerAddress(
            user_id=user_id,
            recipient_name=body.customer_name.strip(),
            recipient_phone=body.customer_phone.strip(),
            full_address=full_address,
            is_default=True,
            street_address="",
            province_name="",
            district_name="",
            ward_name="",
            province_id=0,
            district_id=0,
            ward_code="",
        )
    )


async def clear_checkout_cart(session, *, user_id, guest_token, direct_items):
    # Buy now is a separate selection; it must not remove unrelated cart contents.
    if direct_items is not None:
        return
    cart, _ = await cart_service._get_or_create_cart(
        session, user_id=user_id, guest_token=guest_token
    )
    await session.execute(delete(CartItem).where(CartItem.cart_id == cart.id))


def line_snapshot(lines: list[ResolvedLine]) -> list[dict]:
    snaps = []
    for line in lines:
        entry: dict = {
            "variant_id": str(line.variant.id),
            "qty": line.qty,
            "price": line.variant.price,
        }
        if line.print_text:
            entry["print_text"] = line.print_text
        if line.combo_print_texts:
            entry["combo_print_texts"] = line.combo_print_texts
        snaps.append(entry)
    return sorted(
        snaps,
        key=lambda x: (
            x["variant_id"],
            x.get("print_text") or "",
            json.dumps(x.get("combo_print_texts") or {}, sort_keys=True),
        ),
    )


async def price_lines(session, lines: list[ResolvedLine], body, user_id):
    subtotal = sum(line.variant.price * line.qty for line in lines)
    weight = sum(
        (
            compute_combo_unit_weight_grams(line.components)
            if getattr(line.product, "is_combo", False)
            else line.variant.weight_grams
        )
        * line.qty
        for line in lines
    )
    from app.modules.catalog.shipping_settings import shop_shipping_fees

    base_fee, per_kg_fee = await shop_shipping_fees(session)
    # Shop-configured customer fee, not a fabricated quote from a real carrier.
    shipping_fee = base_fee + max(1, (weight + 999) // 1000) * per_kg_fee

    discount_amount = 0
    shipping_discount = 0
    promotion_id = None
    coupon_snapshot = None
    promo = None
    if body.promo_code:
        promo = await promo_service.validate_promo(
            session,
            code=body.promo_code,
            subtotal=subtotal,
            user_id=user_id,
            customer_phone=body.customer_phone,
        )
        discount_amount, shipping_discount = promo_service.compute_discount(
            promo, subtotal=subtotal, shipping_fee=shipping_fee
        )
        promotion_id = promo.id
        coupon_snapshot = promo.code

    minimum = await regional_minimum(session, body.shipping_address)
    shipping_details: dict[str, str | int] = {}
    if minimum is not None and subtotal >= minimum:
        shipping_discount = shipping_fee
        shipping_details["free_shipping_source"] = "region"
    elif promo is not None and promo.discount_type == "free_shipping":
        shipping_details["free_shipping_source"] = "promo"
    elif minimum is not None and shipping_fee > 0:
        shipping_details["free_shipping_remaining"] = minimum - subtotal

    total = max(0, subtotal - discount_amount + shipping_fee - shipping_discount)

    return (
        {
            "subtotal_amount": subtotal,
            "discount_amount": discount_amount,
            "shipping_fee": shipping_fee,
            "shipping_discount": shipping_discount,
            "total_amount": total,
            **shipping_details,
        },
        promotion_id,
        coupon_snapshot,
    )


async def create_quote(session, *, user_id, guest_token, body):
    if not user_id and not guest_token:
        raise HTTPException(400, "Vui lòng mở giỏ hàng trước khi xem báo giá.")
    if not body.customer_name.strip() or not body.customer_phone.strip():
        raise HTTPException(422, "Vui lòng nhập tên và số điện thoại nhận hàng.")
    full_address = str(body.shipping_address.get("full_address", "")).strip()
    parts_complete = all(
        str(body.shipping_address.get(k, "")).strip()
        for k in ("province", "district", "ward", "street")
    )
    if not full_address and not parts_complete:
        raise HTTPException(422, "Vui lòng nhập đầy đủ địa chỉ nhận hàng.")
    address_text = full_address or ", ".join(
        str(body.shipping_address[k]) for k in ("street", "ward", "district", "province")
    )
    address_error = delivery_address_error(address_text)
    if address_error:
        raise HTTPException(422, address_error)
    lines = await _resolve_line_items(
        session, user_id=user_id, guest_token=guest_token, body_items=body.items
    )
    totals, _, _ = await price_lines(session, lines, body, user_id)
    quote = CheckoutQuote(
        owner_key=str(user_id) if user_id else hash_token(guest_token),
        request_hash=fingerprint(body),
        totals=totals,
        lines=line_snapshot(lines),
        expires_at=datetime.now(UTC) + timedelta(minutes=10),
    )
    session.add(quote)
    await session.flush()
    return {"quote_id": str(quote.id), "expires_at": quote.expires_at, **totals, "items": quote.lines}
