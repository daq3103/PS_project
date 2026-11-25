from __future__ import annotations

import json
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import new_guest_token
from app.models.catalog import Product, ProductImage, ProductVariant
from app.models.commerce import Cart, CartItem
from app.modules.cart.schemas import CartComboComponentOut, CartItemOut, CartOut
from app.modules.catalog.combo_utils import (
    compute_combo_available_qty,
    load_combo_specs_map,
    validate_combo_print_texts,
    validate_product_print_text,
)


def cart_line_key(
    variant_id: UUID | str,
    print_text: str | None = None,
    combo_print_texts: dict[str, str] | None = None,
) -> tuple[str, str, str]:
    """Canonical identity of a cart line: merges only when variant AND print text(s) match."""
    return (
        str(variant_id),
        print_text or "",
        json.dumps(combo_print_texts or {}, sort_keys=True, separators=(",", ":")),
    )


async def _get_or_create_cart(
    session: AsyncSession,
    *,
    user_id: UUID | None,
    guest_token: str | None,
) -> tuple[Cart, str | None]:
    """Return cart and possibly newly minted guest_token."""
    minted: str | None = None
    if user_id or guest_token:
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"cart:{user_id or guest_token}"},
        )
    if user_id:
        cart = await session.scalar(select(Cart).where(Cart.user_id == user_id))
        if cart:
            return cart, None
        cart = Cart(user_id=user_id)
        session.add(cart)
        await session.flush()
        return cart, None

    token = guest_token or new_guest_token()
    if not guest_token:
        minted = token
    cart = await session.scalar(select(Cart).where(Cart.guest_token == token))
    if cart:
        return cart, minted
    cart = Cart(guest_token=token)
    session.add(cart)
    await session.flush()
    return cart, minted


async def get_cart_out(
    session: AsyncSession,
    *,
    user_id: UUID | None,
    guest_token: str | None,
) -> tuple[CartOut, str | None]:
    cart, minted = await _get_or_create_cart(
        session, user_id=user_id, guest_token=guest_token
    )
    items = await _load_items(session, cart.id)
    return _to_cart_out(cart.id, items), minted


async def add_item(
    session: AsyncSession,
    *,
    user_id: UUID | None,
    guest_token: str | None,
    variant_id: UUID,
    qty: int,
    print_text: str | None = None,
    combo_print_texts: dict[str, str] | None = None,
) -> tuple[CartOut, str | None]:
    variant = await session.get(ProductVariant, variant_id)
    if not variant or not variant.is_active:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Biến thể không tồn tại")
    product = await session.get(Product, variant.product_id)
    if not product or product.status != "active":
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Sản phẩm không tồn tại")

    if getattr(product, "is_combo", False):
        specs = (await load_combo_specs_map(session, [product.id])).get(product.id, [])
        avail_qty = compute_combo_available_qty(specs)
        norm_print_text = None
        norm_combo_texts = validate_combo_print_texts(specs, combo_print_texts, print_text)
    else:
        avail_qty = variant.cached_available_qty
        norm_print_text = validate_product_print_text(
            print_text,
            requires_print_text=bool(getattr(product, "requires_print_text", False)),
            max_length=int(getattr(product, "print_text_max_length", 30) or 30),
        )
        norm_combo_texts = None

    cart, minted = await _get_or_create_cart(
        session, user_id=user_id, guest_token=guest_token
    )
    same_variant_items = list(
        (
            await session.scalars(
                select(CartItem).where(
                    CartItem.cart_id == cart.id, CartItem.variant_id == variant_id
                )
            )
        ).all()
    )
    total_for_variant = sum(i.qty for i in same_variant_items) + qty
    if total_for_variant > avail_qty:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"Chỉ còn {avail_qty} sản phẩm trong kho",
        )

    target_key = cart_line_key(variant_id, norm_print_text, norm_combo_texts)
    existing = next(
        (
            i
            for i in same_variant_items
            if cart_line_key(i.variant_id, i.print_text, i.combo_print_texts) == target_key
        ),
        None,
    )
    if existing:
        if existing.qty + qty > 99:
            raise HTTPException(
                422,
                detail="Mỗi dòng trong giỏ tối đa 99 sản phẩm.",
            )
        existing.qty = existing.qty + qty
    else:
        session.add(
            CartItem(
                cart_id=cart.id,
                variant_id=variant_id,
                qty=qty,
                print_text=norm_print_text,
                combo_print_texts=norm_combo_texts,
            )
        )
    await session.flush()
    items = await _load_items(session, cart.id)
    return _to_cart_out(cart.id, items), minted


async def update_item(
    session: AsyncSession,
    *,
    user_id: UUID | None,
    guest_token: str | None,
    item_id: UUID,
    qty: int,
) -> CartOut:
    cart, _ = await _get_or_create_cart(session, user_id=user_id, guest_token=guest_token)
    item = await session.get(CartItem, item_id)
    if not item or item.cart_id != cart.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mục giỏ không tồn tại")

    variant = await session.get(ProductVariant, item.variant_id)
    if variant:
        product = await session.get(Product, variant.product_id)
        if product and getattr(product, "is_combo", False):
            specs = (await load_combo_specs_map(session, [product.id])).get(product.id, [])
            avail_qty = compute_combo_available_qty(specs)
        else:
            avail_qty = variant.cached_available_qty
        same_variant_items = list(
            (
                await session.scalars(
                    select(CartItem).where(
                        CartItem.cart_id == cart.id, CartItem.variant_id == item.variant_id
                    )
                )
            ).all()
        )
        other_qty = sum(i.qty for i in same_variant_items if i.id != item.id)
        if other_qty + qty > avail_qty:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail=f"Chỉ còn {avail_qty} sản phẩm trong kho",
            )

    item.qty = qty
    await session.flush()
    items = await _load_items(session, cart.id)
    return _to_cart_out(cart.id, items)


async def remove_item(
    session: AsyncSession,
    *,
    user_id: UUID | None,
    guest_token: str | None,
    item_id: UUID,
) -> CartOut:
    cart, _ = await _get_or_create_cart(session, user_id=user_id, guest_token=guest_token)
    item = await session.get(CartItem, item_id)
    if not item or item.cart_id != cart.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Mục giỏ không tồn tại")
    await session.delete(item)
    await session.flush()
    items = await _load_items(session, cart.id)
    return _to_cart_out(cart.id, items)


async def merge_guest_cart_into_user(
    session: AsyncSession, *, guest_token: str, user_id: UUID
) -> None:
    """Gộp giỏ guest → user: chỉ cộng dồn khi cùng variant VÀ cùng nội dung in."""
    for key in sorted((f"cart:{user_id}", f"cart:{guest_token}")):
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": key},
        )
    guest_cart = await session.scalar(select(Cart).where(Cart.guest_token == guest_token))
    if not guest_cart:
        return

    user_cart = await session.scalar(select(Cart).where(Cart.user_id == user_id))
    if not user_cart:
        guest_cart.user_id = user_id
        guest_cart.guest_token = None
        await session.flush()
        await _clamp_merged_cart(session, guest_cart.id)
        return

    user_items = list(
        (await session.scalars(select(CartItem).where(CartItem.cart_id == user_cart.id))).all()
    )
    guest_items = list(
        (await session.scalars(select(CartItem).where(CartItem.cart_id == guest_cart.id))).all()
    )
    by_key = {
        cart_line_key(ui.variant_id, ui.print_text, ui.combo_print_texts): ui
        for ui in user_items
    }
    for gi in guest_items:
        k = cart_line_key(gi.variant_id, gi.print_text, gi.combo_print_texts)
        if k in by_key:
            by_key[k].qty = min(99, by_key[k].qty + gi.qty)
        else:
            created = CartItem(
                cart_id=user_cart.id,
                variant_id=gi.variant_id,
                qty=min(99, gi.qty),
                print_text=gi.print_text,
                combo_print_texts=gi.combo_print_texts,
            )
            session.add(created)
            by_key[k] = created

    await session.execute(
        text("DELETE FROM cart_items WHERE cart_id = :gid"),
        {"gid": guest_cart.id},
    )
    await session.delete(guest_cart)
    await session.flush()
    await _clamp_merged_cart(session, user_cart.id)


async def _clamp_merged_cart(session: AsyncSession, cart_id: UUID) -> None:
    await session.execute(
        text(
            """
            UPDATE cart_items ci
            SET qty = LEAST(ci.qty, 99, GREATEST(1, pv.cached_available_qty))
            FROM product_variants pv
            WHERE ci.variant_id = pv.id AND ci.cart_id = :cid
            """
        ),
        {"cid": cart_id},
    )


async def _load_items(session: AsyncSession, cart_id: UUID) -> list[CartItemOut]:
    stmt = (
        select(CartItem, ProductVariant, Product)
        .join(ProductVariant, ProductVariant.id == CartItem.variant_id)
        .join(Product, Product.id == ProductVariant.product_id)
        .where(CartItem.cart_id == cart_id)
        .order_by(CartItem.created_at, CartItem.id)
    )
    rows = (await session.execute(stmt)).all()
    image_rows = (
        (
            await session.scalars(
                select(ProductImage)
                .where(ProductImage.product_id.in_({product.id for _item, _variant, product in rows}))
                .order_by(ProductImage.sort_order, ProductImage.created_at)
            )
        ).all()
        if rows
        else []
    )
    combo_pids = [product.id for _item, _variant, product in rows if getattr(product, "is_combo", False)]
    combo_specs_map = await load_combo_specs_map(session, combo_pids) if combo_pids else {}

    out: list[CartItemOut] = []
    for item, variant, product in rows:
        image = next(
            (i for i in image_rows if i.product_id == product.id and i.variant_id == variant.id),
            None,
        )
        if image is None:
            image = next(
                (i for i in image_rows if i.product_id == product.id and i.variant_id is None),
                None,
            )
        is_combo = bool(getattr(product, "is_combo", False))
        combo_components_out: list[CartComboComponentOut] = []
        if is_combo:
            specs = combo_specs_map.get(product.id, [])
            avail_qty = compute_combo_available_qty(specs)
            texts = item.combo_print_texts or {}
            combo_components_out = [
                CartComboComponentOut(
                    component_id=s.component_id,
                    product_name=s.product_name,
                    product_slug=s.product_slug,
                    variant_title=s.variant_title,
                    qty=s.qty,
                    image=s.image,
                    requires_print_text=s.requires_print_text,
                    print_text_max_length=s.print_text_max_length,
                    print_text=texts.get(str(s.component_id)),
                )
                for s in specs
            ]
        else:
            avail_qty = variant.cached_available_qty

        available = variant.is_active and product.status == "active" and avail_qty > 0
        label = None
        if not variant.is_active or product.status != "active":
            label = "Không còn bán"
        elif avail_qty <= 0:
            label = "Hết hàng"
        out.append(
            CartItemOut(
                id=item.id,
                variant_id=item.variant_id,
                qty=item.qty,
                sku=variant.sku,
                title=variant.title,
                product_name=product.name,
                product_slug=product.slug,
                image_url=image.r2_url if image else None,
                unit_price=variant.price,
                cached_available_qty=avail_qty,
                is_available=available,
                unavailable_label=label,
                is_combo=is_combo,
                print_text=item.print_text,
                combo_print_texts=item.combo_print_texts,
                combo_components=combo_components_out,
                updated_at=item.updated_at,
            )
        )
    return out


def _to_cart_out(cart_id: UUID, items: list[CartItemOut]) -> CartOut:
    subtotal = sum(
        (i.unit_price or 0) * i.qty for i in items if i.is_available and i.unit_price is not None
    )
    return CartOut(
        id=cart_id,
        items=items,
        item_count=sum(i.qty for i in items),
        subtotal=subtotal,
    )
