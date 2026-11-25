"""Admin Combo management endpoints under /api/v1/admin/combos."""

from __future__ import annotations

import secrets
from collections.abc import Sequence
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from slugify import slugify
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import require_warehouse_or_owner
from app.models.catalog import Category, ComboComponent, Product, ProductVariant
from app.models.user import User
from app.modules.admin.archive import visible
from app.modules.catalog import service as catalog_service
from app.modules.catalog.combo_utils import (
    compute_combo_available_qty,
    compute_combo_unit_weight_grams,
    load_combo_specs_map,
)
from app.modules.catalog.schemas import PetType, ProductImageOut, ProductStatus
from app.modules.inventory.fefo_service import refresh_combo_product_cache

router = APIRouter(
    prefix="/api/v1/admin/combos",
    tags=["combos"],
    dependencies=[Depends(require_warehouse_or_owner)],
)


class ComboComponentIn(BaseModel):
    component_variant_id: UUID
    qty: int = Field(default=1, ge=1, le=99)
    sort_order: int | None = None


class ComboCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    slug: str | None = Field(default=None, max_length=255)
    description: str | None = None
    pet_type: PetType = PetType.both
    status: ProductStatus = ProductStatus.active
    price: int = Field(gt=0, description="VNĐ")
    compare_at_price: int | None = Field(default=None, gt=0)
    components: list[ComboComponentIn]


class ComboUpdateIn(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    slug: str | None = Field(default=None, max_length=255)
    description: str | None = None
    pet_type: PetType | None = None
    status: ProductStatus | None = None
    price: int | None = Field(default=None, gt=0)
    compare_at_price: int | None = Field(default=None, ge=0)
    components: list[ComboComponentIn] | None = None


class ComboAdminComponentOut(BaseModel):
    component_id: UUID
    component_variant_id: UUID
    product_id: UUID
    product_name: str
    product_slug: str
    variant_title: str
    sku: str
    qty: int
    sort_order: int
    unit_price: int
    weight_grams: int
    available_qty: int
    requires_print_text: bool = False
    print_text_max_length: int = 30
    image: str | None = None


class ComboAdminOut(BaseModel):
    id: UUID
    variant_id: UUID | None
    name: str
    slug: str
    description: str | None
    pet_type: str
    status: str
    price: int
    compare_at_price: int | None
    retail_sum: int
    available_qty: int
    images: list[ProductImageOut] = Field(default_factory=list)
    components: list[ComboAdminComponentOut] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


def validate_combo_rules(
    components: Sequence[ComboComponentIn],
    *,
    price: int,
    compare_at_price: int | None,
) -> None:
    if price <= 0:
        raise HTTPException(
            422,
            detail="Giá combo phải lớn hơn 0.",
        )
    if compare_at_price is not None and compare_at_price < price:
        raise HTTPException(
            422,
            detail="Giá gốc phải lớn hơn hoặc bằng giá bán combo hiện tại.",
        )
    if not components or (len(components) == 1 and components[0].qty < 2):
        raise HTTPException(
            422,
            detail="Combo cần ít nhất 2 sản phẩm thành phần hoặc 1 sản phẩm có số lượng từ 2 trở lên.",
        )
    seen: set[UUID] = set()
    for comp in components:
        if comp.qty < 1:
            raise HTTPException(
                422,
                detail="Số lượng thành phần phải từ 1 trở lên.",
            )
        if comp.component_variant_id in seen:
            raise HTTPException(
                422,
                detail="Không chọn trùng một biến thể nhiều dòng; hãy tăng số lượng của dòng đó.",
            )
        seen.add(comp.component_variant_id)


async def _get_or_create_combo_category(session: AsyncSession) -> Category:
    cat = await session.scalar(select(Category).where(Category.slug == "combo"))
    if cat:
        if not cat.is_active:
            cat.is_active = True
            await session.flush()
        return cat
    max_order = int(
        (await session.scalar(select(func.coalesce(func.max(Category.sort_order), -1)))) or 0
    )
    cat = Category(
        name="Combo",
        slug="combo",
        sort_order=max_order + 1,
        is_active=True,
        show_in_nav=False,
    )
    session.add(cat)
    await session.flush()
    return cat


async def _load_and_verify_component_variants(
    session: AsyncSession, components: Sequence[ComboComponentIn]
) -> dict[UUID, tuple[ProductVariant, Product]]:
    vids = [c.component_variant_id for c in components]
    rows = (
        await session.execute(
            select(ProductVariant, Product)
            .join(Product, Product.id == ProductVariant.product_id)
            .where(ProductVariant.id.in_(vids))
        )
    ).all()
    found = {pv.id: (pv, p) for pv, p in rows}
    if len(found) != len(set(vids)):
        raise HTTPException(
            422,
            detail="Có biến thể thành phần không tồn tại.",
        )
    for _vid, (_pv, prod) in found.items():
        if prod.is_combo:
            raise HTTPException(
                422,
                detail="Thành phần của combo không được là một combo khác.",
            )
    return found


async def _to_combo_admin_out(session: AsyncSession, product: Product) -> ComboAdminOut:
    specs = (await load_combo_specs_map(session, [product.id])).get(product.id, [])
    avail = compute_combo_available_qty(specs)
    retail_sum = sum(s.unit_price * s.qty for s in specs)
    variant = next((v for v in product.variants if v.is_active), None) or (
        product.variants[0] if product.variants else None
    )
    images = [
        ProductImageOut.model_validate(img)
        for img in sorted(product.images, key=lambda i: (i.sort_order, i.created_at))
    ]
    return ComboAdminOut(
        id=product.id,
        variant_id=variant.id if variant else None,
        name=product.name,
        slug=product.slug,
        description=product.description,
        pet_type=product.pet_type,
        status=product.status,
        price=variant.price if variant else 0,
        compare_at_price=variant.compare_at_price if variant else None,
        retail_sum=retail_sum,
        available_qty=avail,
        images=images,
        components=[
            ComboAdminComponentOut(
                component_id=s.component_id,
                component_variant_id=s.variant_id,
                product_id=s.product_id,
                product_name=s.product_name,
                product_slug=s.product_slug,
                variant_title=s.variant_title,
                sku=s.sku,
                qty=s.qty,
                sort_order=s.sort_order,
                unit_price=s.unit_price,
                weight_grams=s.weight_grams,
                available_qty=s.available_qty,
                requires_print_text=s.requires_print_text,
                print_text_max_length=s.print_text_max_length,
                image=s.image,
            )
            for s in specs
        ],
        created_at=product.created_at,
        updated_at=product.updated_at,
    )


async def _unique_combo_sku(session: AsyncSession) -> str:
    for _ in range(10):
        candidate = f"COMBO-{secrets.token_hex(4).upper()}"
        exists = await session.scalar(
            select(ProductVariant.id).where(ProductVariant.sku == candidate)
        )
        if not exists:
            return candidate
    return f"COMBO-{secrets.token_hex(8).upper()}"


@router.get("", response_model=list[ComboAdminOut])
async def list_combos(session: AsyncSession = Depends(get_db)) -> list[ComboAdminOut]:
    products = await catalog_service.list_products(
        session, is_combo=True, limit=200, offset=0
    )
    if not products:
        return []
    specs_map = await load_combo_specs_map(session, [p.id for p in products])
    out: list[ComboAdminOut] = []
    for product in products:
        specs = specs_map.get(product.id, [])
        avail = compute_combo_available_qty(specs)
        retail_sum = sum(s.unit_price * s.qty for s in specs)
        variant = next((v for v in product.variants if v.is_active), None) or (
            product.variants[0] if product.variants else None
        )
        images = [
            ProductImageOut.model_validate(img)
            for img in sorted(product.images, key=lambda i: (i.sort_order, i.created_at))
        ]
        out.append(
            ComboAdminOut(
                id=product.id,
                variant_id=variant.id if variant else None,
                name=product.name,
                slug=product.slug,
                description=product.description,
                pet_type=product.pet_type,
                status=product.status,
                price=variant.price if variant else 0,
                compare_at_price=variant.compare_at_price if variant else None,
                retail_sum=retail_sum,
                available_qty=avail,
                images=images,
                components=[
                    ComboAdminComponentOut(
                        component_id=s.component_id,
                        component_variant_id=s.variant_id,
                        product_id=s.product_id,
                        product_name=s.product_name,
                        product_slug=s.product_slug,
                        variant_title=s.variant_title,
                        sku=s.sku,
                        qty=s.qty,
                        sort_order=s.sort_order,
                        unit_price=s.unit_price,
                        weight_grams=s.weight_grams,
                        available_qty=s.available_qty,
                        requires_print_text=s.requires_print_text,
                        print_text_max_length=s.print_text_max_length,
                        image=s.image,
                    )
                    for s in specs
                ],
                created_at=product.created_at,
                updated_at=product.updated_at,
            )
        )
    return out


@router.get("/{combo_id}", response_model=ComboAdminOut)
async def get_combo(combo_id: UUID, session: AsyncSession = Depends(get_db)) -> ComboAdminOut:
    product = await catalog_service.get_product(session, combo_id)
    if not product.is_combo:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy combo.")
    return await _to_combo_admin_out(session, product)


@router.post("", response_model=ComboAdminOut, status_code=status.HTTP_201_CREATED)
async def create_combo(
    body: ComboCreateIn,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> ComboAdminOut:
    validate_combo_rules(
        body.components, price=body.price, compare_at_price=body.compare_at_price
    )
    resolved_slug = (body.slug or "").strip() or slugify(body.name.strip())
    if not resolved_slug:
        raise HTTPException(
            422,
            detail="Tên combo cần có chữ hoặc số để tạo đường dẫn.",
        )
    existing = await session.scalar(select(Product.id).where(Product.slug == resolved_slug))
    if existing:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Combo với đường dẫn này đã tồn tại. Vui lòng đổi tên hoặc đường dẫn.",
        )

    found = await _load_and_verify_component_variants(session, body.components)
    category = await _get_or_create_combo_category(session)

    combo_product = Product(
        category_id=category.id,
        name=body.name.strip(),
        slug=resolved_slug,
        pet_type=body.pet_type.value,
        description=body.description.strip() if body.description else None,
        status=body.status.value,
        has_expiry=False,
        is_combo=True,
        requires_print_text=False,
        print_text_max_length=30,
    )
    session.add(combo_product)
    await session.flush()

    weight_entries = [
        {"weight_grams": found[c.component_variant_id][0].weight_grams, "qty": c.qty}
        for c in body.components
    ]
    unit_weight = max(1, compute_combo_unit_weight_grams(weight_entries))
    sku = await _unique_combo_sku(session)

    combo_variant = ProductVariant(
        product_id=combo_product.id,
        sku=sku,
        title="Combo",
        options={"unit": "combo"},
        price=body.price,
        compare_at_price=body.compare_at_price,
        weight_grams=unit_weight,
        cached_available_qty=0,
        is_active=True,
    )
    session.add(combo_variant)
    await session.flush()

    for idx, comp in enumerate(body.components):
        session.add(
            ComboComponent(
                combo_product_id=combo_product.id,
                component_variant_id=comp.component_variant_id,
                qty=comp.qty,
                sort_order=comp.sort_order if comp.sort_order is not None else idx,
            )
        )
    await session.flush()
    await refresh_combo_product_cache(session, combo_product.id)
    await session.commit()

    refreshed = await catalog_service.get_product(session, combo_product.id)
    return await _to_combo_admin_out(session, refreshed)


@router.patch("/{combo_id}", response_model=ComboAdminOut)
async def update_combo(
    combo_id: UUID,
    body: ComboUpdateIn,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> ComboAdminOut:
    stmt = (
        select(Product)
        .where(Product.id == combo_id, visible(Product.id, "products"))
        .options(*catalog_service._product_load_options())
    )
    product = await session.scalar(stmt)
    if not product or not product.is_combo:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy combo.")

    variant = next((v for v in product.variants if v.is_active), None) or (
        product.variants[0] if product.variants else None
    )
    if not variant:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy biến thể combo.")

    fields_set = body.model_fields_set
    next_price = body.price if "price" in fields_set and body.price is not None else variant.price
    if "compare_at_price" in fields_set:
        next_compare = body.compare_at_price if body.compare_at_price else None
    else:
        next_compare = variant.compare_at_price

    if body.components is not None:
        validate_combo_rules(body.components, price=next_price, compare_at_price=next_compare)
    else:
        if next_price <= 0:
            raise HTTPException(422, detail="Giá combo phải lớn hơn 0.")
        if next_compare is not None and next_compare < next_price:
            raise HTTPException(
                422,
                detail="Giá gốc phải lớn hơn hoặc bằng giá bán combo hiện tại.",
            )

    if "name" in fields_set and body.name is not None:
        product.name = body.name.strip()
    if "slug" in fields_set and body.slug is not None:
        next_slug = body.slug.strip() or slugify(product.name)
        if not next_slug:
            raise HTTPException(
                422,
                detail="Tên combo cần có chữ hoặc số để tạo đường dẫn.",
            )
        clash = await session.scalar(
            select(Product.id).where(Product.slug == next_slug, Product.id != product.id)
        )
        if clash:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                detail="Combo với đường dẫn này đã tồn tại. Vui lòng đổi tên hoặc đường dẫn.",
            )
        product.slug = next_slug
    if "description" in fields_set:
        product.description = body.description.strip() if body.description else None
    if "pet_type" in fields_set and body.pet_type is not None:
        product.pet_type = body.pet_type.value
    if "status" in fields_set and body.status is not None:
        product.status = body.status.value

    variant.price = next_price
    variant.compare_at_price = next_compare
    variant.title = "Combo"
    variant.is_active = True

    if body.components is not None:
        found = await _load_and_verify_component_variants(session, body.components)
        existing_rows = list(
            (
                await session.scalars(
                    select(ComboComponent).where(ComboComponent.combo_product_id == product.id)
                )
            ).all()
        )
        by_variant = {row.component_variant_id: row for row in existing_rows}
        keep_variants = {c.component_variant_id for c in body.components}
        for row in existing_rows:
            if row.component_variant_id not in keep_variants:
                await session.delete(row)

        for idx, comp in enumerate(body.components):
            order_val = comp.sort_order if comp.sort_order is not None else idx
            if comp.component_variant_id in by_variant:
                existing_comp = by_variant[comp.component_variant_id]
                existing_comp.qty = comp.qty
                existing_comp.sort_order = order_val
            else:
                session.add(
                    ComboComponent(
                        combo_product_id=product.id,
                        component_variant_id=comp.component_variant_id,
                        qty=comp.qty,
                        sort_order=order_val,
                    )
                )
        weight_entries = [
            {"weight_grams": found[c.component_variant_id][0].weight_grams, "qty": c.qty}
            for c in body.components
        ]
        variant.weight_grams = max(1, compute_combo_unit_weight_grams(weight_entries))

    await session.flush()
    await refresh_combo_product_cache(session, product.id)
    await session.commit()

    refreshed = await catalog_service.get_product(session, product.id)
    return await _to_combo_admin_out(session, refreshed)
