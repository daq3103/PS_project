"""Customizable primary color themes and seasonal decorations for storefront and admin."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import require_owner
from app.models.navigation import SiteThemeSettings
from app.models.user import User

router = APIRouter(prefix="/api/v1", tags=["catalog"])

ThemeKey = Literal["forest", "ocean", "navy", "teal", "terracotta", "plum"]
SeasonalKey = Literal["none", "paws", "noel", "tet", "mid_autumn"]


class SiteThemeOut(BaseModel):
    storefront_theme: str
    admin_theme: str
    seasonal_theme: str = "none"
    seasonal_banner_text: str | None = None
    seasonal_banner_href: str | None = None


class SiteThemeUpdate(BaseModel):
    storefront_theme: ThemeKey
    admin_theme: ThemeKey
    seasonal_theme: SeasonalKey = "none"
    seasonal_banner_text: str | None = Field(default=None, max_length=200)
    seasonal_banner_href: str | None = Field(default=None, max_length=300)

    @field_validator("seasonal_banner_text")
    @classmethod
    def clean_banner_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @field_validator("seasonal_banner_href")
    @classmethod
    def clean_banner_href(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            return None
        if not cleaned.startswith("/") or cleaned.startswith("//"):
            raise ValueError("Đường dẫn thông báo cần bắt đầu bằng dấu / (ví dụ: /shop).")
        return cleaned


@router.get("/theme", response_model=SiteThemeOut)
async def get_site_theme(db: AsyncSession = Depends(get_db)):
    row = await db.get(SiteThemeSettings, 1)
    if not row:
        return SiteThemeOut(storefront_theme="forest", admin_theme="forest", seasonal_theme="none")
    return SiteThemeOut(
        storefront_theme=row.storefront_theme,
        admin_theme=row.admin_theme,
        seasonal_theme=row.seasonal_theme or "none",
        seasonal_banner_text=row.seasonal_banner_text,
        seasonal_banner_href=row.seasonal_banner_href,
    )


@router.put("/admin/theme", response_model=SiteThemeOut)
async def save_site_theme(
    body: SiteThemeUpdate,
    _owner: User = Depends(require_owner),
    db: AsyncSession = Depends(get_db),
):
    row = await db.get(SiteThemeSettings, 1)
    if not row:
        row = SiteThemeSettings(
            id=1,
            storefront_theme=body.storefront_theme,
            admin_theme=body.admin_theme,
            seasonal_theme=body.seasonal_theme,
            seasonal_banner_text=body.seasonal_banner_text,
            seasonal_banner_href=body.seasonal_banner_href,
        )
        db.add(row)
    else:
        row.storefront_theme = body.storefront_theme
        row.admin_theme = body.admin_theme
        row.seasonal_theme = body.seasonal_theme
        row.seasonal_banner_text = body.seasonal_banner_text
        row.seasonal_banner_href = body.seasonal_banner_href
    try:
        await db.commit()
    except Exception as exc:
        await db.rollback()
        raise HTTPException(500, "Không lưu được cấu hình giao diện.") from exc
    await db.refresh(row)
    return SiteThemeOut(
        storefront_theme=row.storefront_theme,
        admin_theme=row.admin_theme,
        seasonal_theme=row.seasonal_theme,
        seasonal_banner_text=row.seasonal_banner_text,
        seasonal_banner_href=row.seasonal_banner_href,
    )