from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import has_staff_permission, require_staff_user
from app.models.admin_archive import AdminArchive
from app.models.catalog import Category, Product, ProductVariant
from app.models.commerce import Order, Promotion
from app.models.inventory import InventoryLot, WarehouseSku
from app.models.user import User
from app.modules.admin.archive import visible
from app.modules.inventory.fefo_service import (
    _refresh_variant_cache,
    refresh_combos_for_component_product,
)

router = APIRouter(prefix="/api/v1/admin/records", tags=["admin-archive"])


@router.delete("/{kind}/{record_id}", status_code=204)
async def remove_record(
    kind: Literal["categories", "products", "lots", "skus", "promotions", "orders"],
    record_id: UUID,
    user: User = Depends(require_staff_user),
    db: AsyncSession = Depends(get_db),
):
    if kind == "orders":
        if user.role != "owner" and not has_staff_permission(user, "platform_manage"):
            raise HTTPException(403, "Chỉ quản lý nền tảng mới xóa đơn khỏi danh sách.")
    elif not has_staff_permission(user, "warehouse"):
        raise HTTPException(403, "Bạn cần quyền quản lý kho để thực hiện thao tác này.")
    if await db.get(AdminArchive, (kind, record_id)):
        return Response(status_code=204)
    model = {
        "categories": Category,
        "products": Product,
        "lots": InventoryLot,
        "skus": WarehouseSku,
        "promotions": Promotion,
        "orders": Order,
    }[kind]
    linked_variant: ProductVariant | None = None
    if kind == "lots":
        existing = await db.get(InventoryLot, record_id)
        if existing and existing.variant_id:
            await db.execute(select(ProductVariant.id).where(ProductVariant.id == existing.variant_id).with_for_update())
    elif kind == "skus":
        linked_variant = await db.scalar(
            select(ProductVariant).where(ProductVariant.warehouse_sku_id == record_id).with_for_update()
        )
    row = await db.scalar(
        select(model).where(model.id == record_id).with_for_update().execution_options(populate_existing=True)
    )
    if not row:
        raise HTTPException(404, "Không tìm thấy bản ghi.")
    if await db.get(AdminArchive, (kind, record_id)):
        return Response(status_code=204)
    if kind == "categories":
        if await db.scalar(select(Product.id).where(Product.category_id == record_id, visible(Product.id, "products")).limit(1)):
            raise HTTPException(409, "Danh mục còn sản phẩm. Chuyển hoặc xóa các sản phẩm trước.")
        row.is_active = False
    elif kind == "products":
        row.status = "hidden"
        await db.execute(update(ProductVariant).where(ProductVariant.product_id == record_id).values(is_active=False))
        await db.flush()
        await refresh_combos_for_component_product(db, record_id)
    elif kind == "promotions":
        row.is_active = False
    elif kind == "lots":
        if row.qty_reserved > 0:
            raise HTTPException(
                409,
                "Không thể xóa lô đang giữ hàng cho đơn chưa giao. Hãy xử lý hoặc hủy đơn trước.",
            )
        row.status = "locked"
        await db.flush()
        if row.variant_id:
            await _refresh_variant_cache(db, row.variant_id)
    elif kind == "skus":
        lots = (
            await db.scalars(
                select(InventoryLot).where(InventoryLot.sku_id == record_id).with_for_update()
            )
        ).all()
        if any(lot.qty_reserved > 0 for lot in lots):
            raise HTTPException(
                409,
                "SKU đang có lô giữ hàng cho đơn chưa giao — không thể xóa. Hãy xử lý hoặc hủy đơn trước.",
            )
        for lot in lots:
            lot.status = "locked"
            lot.variant_id = None
        if linked_variant:
            linked_variant.warehouse_sku_id = None
            await db.flush()
            await _refresh_variant_cache(db, linked_variant.id)
    elif kind == "orders" and (row.status != "cancelled" or row.payment_status != "unpaid"):
        raise HTTPException(409, "Chỉ xóa khỏi danh sách đơn đã hủy và chưa thu tiền. Đơn đang xử lý hoặc có thanh toán phải giữ để đối soát.")
    db.add(AdminArchive(resource_kind=kind, resource_id=record_id, actor_user_id=user.id))
    await db.commit()
    return Response(status_code=204)


@router.post("/{kind}/{record_id}/restore")
async def restore_record(
    kind: Literal["lots", "skus"],
    record_id: UUID,
    user: User = Depends(require_staff_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    if not has_staff_permission(user, "warehouse"):
        raise HTTPException(403, "Bạn cần quyền quản lý kho để thực hiện thao tác này.")
    archive_row = await db.get(AdminArchive, (kind, record_id))
    if not archive_row:
        return {"status": "ok", "restored": False, "id": str(record_id)}

    if kind == "lots":
        lot = await db.scalar(
            select(InventoryLot).where(InventoryLot.id == record_id).with_for_update()
        )
        if not lot:
            raise HTTPException(404, "Không tìm thấy lô hàng.")
        if await db.get(AdminArchive, ("skus", lot.sku_id)):
            raise HTTPException(
                409,
                "SKU kho của lô này đang nằm trong mục đã xóa. Hãy khôi phục SKU kho trước.",
            )
        linked_variant = await db.scalar(
            select(ProductVariant)
            .where(ProductVariant.warehouse_sku_id == lot.sku_id)
            .with_for_update()
        )
        lot.variant_id = linked_variant.id if linked_variant else None
        lot.status = "active" if lot.qty_on_hand > 0 else "depleted"
        await db.delete(archive_row)
        await db.flush()
        if linked_variant:
            await _refresh_variant_cache(db, linked_variant.id)
        await db.commit()
        return {"status": "ok", "restored": True, "id": str(record_id)}

    sku = await db.scalar(
        select(WarehouseSku).where(WarehouseSku.id == record_id).with_for_update()
    )
    if not sku:
        raise HTTPException(404, "Không tìm thấy SKU kho.")
    await db.delete(archive_row)
    linked_variant = await db.scalar(
        select(ProductVariant)
        .where(ProductVariant.warehouse_sku_id == sku.id)
        .with_for_update()
    )
    lots = (
        await db.scalars(
            select(InventoryLot)
            .where(InventoryLot.sku_id == sku.id, visible(InventoryLot.id, "lots"))
            .with_for_update()
        )
    ).all()
    for lot in lots:
        lot.variant_id = linked_variant.id if linked_variant else None
        lot.status = "active" if lot.qty_on_hand > 0 else "depleted"
    await db.flush()
    if linked_variant:
        await _refresh_variant_cache(db, linked_variant.id)
    await db.commit()
    return {"status": "ok", "restored": True, "id": str(record_id)}
