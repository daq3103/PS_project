"""Customer-facing shipping fees; editable by Shop staff in admin."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import require_shop_staff
from app.models.navigation import ShopShippingSettings
from app.models.user import User

router = APIRouter(prefix="/api/v1", tags=["catalog"])


class ShopShippingOut(BaseModel):
    shipping_base_fee: int
    shipping_per_kg_fee: int


class ShopShippingUpdate(BaseModel):
    shipping_base_fee: int = Field(ge=0, le=10_000_000)
    shipping_per_kg_fee: int = Field(ge=0, le=1_000_000)


async def shop_shipping_fees(session: AsyncSession) -> tuple[int, int]:
    row = await session.get(ShopShippingSettings, 1)
    if row:
        return row.shipping_base_fee, row.shipping_per_kg_fee
    settings = get_settings()
    return settings.shipping_base_fee, settings.shipping_per_kg_fee


@router.get("/admin/shop/shipping", response_model=ShopShippingOut)
async def admin_get_shipping(
    _staff: User = Depends(require_shop_staff),
    db: AsyncSession = Depends(get_db),
):
    base, per_kg = await shop_shipping_fees(db)
    return ShopShippingOut(shipping_base_fee=base, shipping_per_kg_fee=per_kg)


@router.put("/admin/shop/shipping", response_model=ShopShippingOut)
async def admin_save_shipping(
    body: ShopShippingUpdate,
    _staff: User = Depends(require_shop_staff),
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(ShopShippingSettings, 1)
    if not row:
        row = ShopShippingSettings(
            id=1,
            shipping_base_fee=body.shipping_base_fee,
            shipping_per_kg_fee=body.shipping_per_kg_fee,
        )
        db.add(row)
    else:
        row.shipping_base_fee = body.shipping_base_fee
        row.shipping_per_kg_fee = body.shipping_per_kg_fee
    try:
        await db.commit()
    except Exception as exc:
        await db.rollback()
        raise HTTPException(500, "Không lưu được cấu hình phí giao hàng.") from exc
    await db.refresh(row)
    return ShopShippingOut(
        shipping_base_fee=row.shipping_base_fee,
        shipping_per_kg_fee=row.shipping_per_kg_fee,
    )