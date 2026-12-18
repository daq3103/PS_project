"""Warehouse-first SKU linking: variants attach to warehouse SKUs after receipt."""

from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.admin_archive import AdminArchive
from app.models.catalog import Product, ProductVariant
from app.models.inventory import InventoryLot, WarehouseSku
from app.modules.admin.archive import visible
from app.modules.inventory.fefo_service import _refresh_variant_cache


async def get_sku_or_404(session: AsyncSession, sku_id: UUID) -> WarehouseSku:
    sku = await session.get(WarehouseSku, sku_id)
    if not sku:
        raise HTTPException(404, "Không tìm thấy SKU kho.")
    return sku


async def link_variant_sku(
    session: AsyncSession, variant: ProductVariant, sku: WarehouseSku
) -> None:
    """Attach a variant to a warehouse SKU and hand its lots over (1:1)."""
    if variant.warehouse_sku_id == sku.id:
        return
    if variant.warehouse_sku_id:
        raise HTTPException(409, "Mẫu hàng đã liên kết SKU kho khác. Gỡ liên kết trước.")
    taken = await session.scalar(
        select(ProductVariant.id).where(ProductVariant.warehouse_sku_id == sku.id)
    )
    if taken:
        raise HTTPException(409, f"SKU {sku.sku} đã liên kết với mẫu hàng khác.")
    variant.warehouse_sku_id = sku.id
    await session.flush()
    await session.execute(
        text(
            """
            UPDATE inventory_lots
            SET variant_id = :vid, updated_at = NOW()
            WHERE sku_id = :sid AND variant_id IS DISTINCT FROM :vid
            """
        ),
        {"vid": variant.id, "sid": sku.id},
    )
    await _refresh_variant_cache(session, variant.id)
    if hasattr(session, "refresh"):
        await session.refresh(variant)


async def unlink_variant_sku(session: AsyncSession, variant: ProductVariant) -> None:
    """Detach variant from its SKU; only allowed when no stock remains."""
    if not variant.warehouse_sku_id:
        return
    remaining = await session.scalar(
        select(func.count(InventoryLot.id)).where(
            InventoryLot.sku_id == variant.warehouse_sku_id,
            InventoryLot.status != "locked",
            visible(InventoryLot.id, "lots"),
            (InventoryLot.qty_on_hand > 0) | (InventoryLot.qty_reserved > 0),
        )
    )
    if remaining:
        raise HTTPException(
            409, "SKU còn tồn kho hoặc đang giữ cho đơn — không thể gỡ liên kết."
        )
    sku_id = variant.warehouse_sku_id
    variant.warehouse_sku_id = None
    await session.flush()
    await session.execute(
        text("UPDATE inventory_lots SET variant_id = NULL, updated_at = NOW() WHERE sku_id = :sid"),
        {"sid": sku_id},
    )
    await _refresh_variant_cache(session, variant.id)
    if hasattr(session, "refresh"):
        await session.refresh(variant)


async def ensure_variant_warehouse_sku(
    session: AsyncSession, product: Product, variant: ProductVariant
) -> WarehouseSku:
    """Create (or reuse an unlinked) warehouse SKU and attach it 1:1 to a variant."""
    if variant.warehouse_sku_id:
        return await get_sku_or_404(session, variant.warehouse_sku_id)

    base_code = (variant.sku or "").strip().upper()[:100] or f"SKU-{variant.id.hex[:8].upper()}"
    existing = await session.scalar(
        select(WarehouseSku).where(func.upper(WarehouseSku.sku) == base_code)
    )
    if existing:
        is_archived = (
            await session.get(AdminArchive, ("skus", existing.id))
            if hasattr(session, "get")
            else None
        )
        taken = await session.scalar(
            select(ProductVariant.id).where(ProductVariant.warehouse_sku_id == existing.id)
        )
        if not taken and not is_archived:
            await link_variant_sku(session, variant, existing)
            return existing
        code = f"{base_code[:92]}-{variant.id.hex[:6].upper()}"
    else:
        code = base_code

    title_clean = (variant.title or "").strip()
    product_name = (product.name or "").strip()
    sku_name = (
        product_name
        if title_clean in ("", "Mặc định")
        else f"{product_name} — {title_clean}"
    )[:200]
    raw_unit = (variant.options or {}).get("unit") if isinstance(variant.options, dict) else None
    sku_unit = (str(raw_unit).strip()[:30] if raw_unit else "") or "cái"

    sku = WarehouseSku(sku=code, name=sku_name or code, unit=sku_unit)
    session.add(sku)
    await session.flush()
    await link_variant_sku(session, variant, sku)
    return sku
