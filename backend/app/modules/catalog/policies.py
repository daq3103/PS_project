import re
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field, StringConstraints, field_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import require_shop_staff
from app.models.policy_page import PolicyPage

Db = Annotated[AsyncSession, Depends(get_db)]
REQUIRED_PAGES = {"doi-tra", "bao-mat", "giao-hang", "lien-he"}
NOT_FOUND = "Không tìm thấy trang chính sách."
SLUG_PATTERN = r"^[a-z0-9]+(?:-[a-z0-9]+)*$"


class PolicyInput(BaseModel):
    model_config = {"extra": "forbid"}

    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    content: str = Field(min_length=1, max_length=100_000)
    product_summary: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    is_published: bool = Field(strict=True)
    sort_order: int = Field(ge=0, le=2_147_483_647, strict=True)

    @field_validator("content")
    @classmethod
    def require_content(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Nội dung không được để trống.")
        return value

    @field_validator("title", "content", "product_summary")
    @classmethod
    def reject_null_character(cls, value: str | None) -> str | None:
        if value is not None and "\x00" in value:
            raise ValueError("Văn bản chứa ký tự không hợp lệ.")
        return value


class PolicyCreate(PolicyInput):
    slug: str = Field(min_length=1, max_length=80, pattern=SLUG_PATTERN)


class PolicyLink(BaseModel):
    model_config = {"from_attributes": True}

    slug: str
    title: str
    product_summary: str | None


class PublicPolicy(PolicyLink):
    content: str


class AdminPolicy(PublicPolicy):
    id: int
    is_published: bool
    sort_order: int
    updated_at: datetime


router = APIRouter(prefix="/api/v1/shop/policies", tags=["catalog"])
admin_router = APIRouter(
    prefix="/api/v1/admin/shop/policies", tags=["catalog"], dependencies=[Depends(require_shop_staff)]
)


@router.get("", response_model=list[PolicyLink])
async def list_public_policies(db: Db):
    columns = (PolicyPage.slug, PolicyPage.title, PolicyPage.product_summary)
    statement = select(*columns).where(PolicyPage.is_published.is_(True))
    return (await db.execute(statement.order_by(PolicyPage.sort_order, PolicyPage.id))).mappings().all()


@router.get("/{slug}", response_model=PublicPolicy)
async def get_public_policy(slug: str, db: Db):
    return await get_policy(db, slug, published_only=True)


@admin_router.get("", response_model=list[AdminPolicy])
async def list_admin_policies(db: Db):
    return (await db.scalars(select(PolicyPage).order_by(PolicyPage.sort_order, PolicyPage.id))).all()


async def get_policy(db: AsyncSession, slug: str, *, published_only: bool = False) -> PolicyPage:
    if len(slug) > 80 or not re.fullmatch(SLUG_PATTERN, slug):
        raise HTTPException(404, NOT_FOUND)
    statement = select(PolicyPage).where(PolicyPage.slug == slug)
    if published_only:
        statement = statement.where(PolicyPage.is_published.is_(True))
    page = await db.scalar(statement)
    if page is None:
        raise HTTPException(404, NOT_FOUND)
    return page


@admin_router.get("/{slug}", response_model=AdminPolicy)
async def get_admin_policy(slug: str, db: Db):
    return await get_policy(db, slug)


@admin_router.post("", response_model=AdminPolicy, status_code=201)
async def create_policy(body: PolicyCreate, db: Db):
    statement = (
        insert(PolicyPage)
        .values(**body.model_dump())
        .on_conflict_do_nothing(index_elements=[PolicyPage.slug])
        .returning(PolicyPage)
    )
    page = await db.scalar(statement)
    if page is None:
        raise RequestValidationError([
            {"type": "value_error", "loc": ("body", "slug"), "msg": "Đường dẫn này đã được sử dụng."}
        ])
    return page


@admin_router.put("/{slug}", response_model=AdminPolicy)
async def update_policy(slug: str, body: PolicyInput, db: Db):
    page = await get_policy(db, slug)
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(page, field, value)
    await db.flush()
    await db.refresh(page)
    return page


@admin_router.delete("/{slug}", status_code=204)
async def delete_policy(slug: str, db: Db):
    if slug in REQUIRED_PAGES:
        raise HTTPException(409, "Trang chính sách mặc định chỉ có thể ngừng xuất bản.")
    await db.delete(await get_policy(db, slug))
