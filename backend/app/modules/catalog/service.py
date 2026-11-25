from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.catalog import (
    Category,
    ComboComponent,
    Product,
    ProductImage,
    ProductVariant,
    Review,
)
from app.modules.admin.archive import visible
from app.modules.catalog.combo_utils import compute_combo_available_qty, load_combo_specs_map
from app.modules.catalog.schemas import (
    CategoryCreate,
    CategoryUpdate,
    ProductCreate,
    ProductImageUpdateIn,
    ProductOut,
    ProductReviewsOut,
    ProductUpdate,
    PublicReviewItemOut,
    VariantCreate,
    VariantUpdate,
)
from app.modules.inventory.fefo_service import (
    refresh_combos_for_component_product,
    refresh_combos_for_component_variants,
)


def _product_load_options():
    return (
        selectinload(Product.variants),
        selectinload(Product.images),
        selectinload(Product.combo_items)
        .selectinload(ComboComponent.component_variant)
        .selectinload(ProductVariant.product)
        .selectinload(Product.images),
    )


def compute_loaded_combo_qty(product: Product) -> int:
    loaded = getattr(product, "combo_items", None) or []
    entries: list[dict] = []
    for cc in loaded:
        cv = cc.__dict__.get("component_variant")
        if not cv:
            return 0
        cp = cv.__dict__.get("product")
        if not cp:
            return 0
        entries.append(
            {
                "qty": cc.qty,
                "available_qty": cv.cached_available_qty,
                "variant_is_active": bool(cv.is_active),
                "product_is_active": cp.status == "active",
            }
        )
    return compute_combo_available_qty(entries)


def to_product_out(product: Product) -> ProductOut:
    out = ProductOut.model_validate(product)
    if getattr(product, "is_combo", False):
        avail = compute_loaded_combo_qty(product)
        out = out.model_copy(
            update={
                "variants": [
                    v.model_copy(update={"cached_available_qty": avail}) for v in out.variants
                ]
            }
        )
    return out


async def list_categories(session: AsyncSession, *, active_only: bool = False) -> list[Category]:
    stmt = select(Category).where(visible(Category.id, "categories")).order_by(Category.sort_order, Category.name)
    if active_only:
        stmt = stmt.where(Category.is_active.is_(True))
    result = await session.execute(stmt)
    return list(result.scalars().all())


async def create_category(session: AsyncSession, data: CategoryCreate) -> Category:
    existing = await session.scalar(select(Category).where(Category.slug == data.slug))
    if existing:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Danh mục này đã tồn tại. Vui lòng đặt tên khác.")
    payload = data.model_dump()
    if "sort_order" not in data.model_fields_set:
        payload["sort_order"] = int((await session.scalar(select(func.coalesce(func.max(Category.sort_order), -1)))) or 0) + 1
    cat = Category(**payload)
    session.add(cat)
    await session.flush()
    return cat


async def update_category(
    session: AsyncSession, category_id: UUID, data: CategoryUpdate
) -> Category:
    cat = await session.get(Category, category_id)
    if not cat:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy danh mục.")
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(cat, k, v)
    await session.flush()
    return cat


async def get_product_by_slug(session: AsyncSession, slug: str) -> Product:
    stmt = (
        select(Product)
        .where(Product.slug == slug, visible(Product.id, "products"))
        .options(*_product_load_options())
    )
    product = await session.scalar(stmt)
    if not product:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy sản phẩm.")
    return product


async def get_product(session: AsyncSession, product_id: UUID) -> Product:
    stmt = (
        select(Product)
        .where(Product.id == product_id, visible(Product.id, "products"))
        .options(*_product_load_options())
    )
    product = await session.scalar(stmt)
    if not product:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy sản phẩm.")
    return product


async def get_category_by_slug(session: AsyncSession, slug: str) -> Category:
    cat = await session.scalar(select(Category).where(Category.slug == slug))
    if not cat:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy danh mục.")
    return cat


async def list_products(
    session: AsyncSession,
    *,
    category_id: UUID | None = None,
    category_slug: str | None = None,
    status_filter: str | None = None,
    public_only: bool = False,
    pet_type: str | None = None,
    brand: str | None = None,
    q: str | None = None,
    min_price: int | None = None,
    max_price: int | None = None,
    life_stage: str | None = None,
    in_stock: bool = False,
    is_combo: bool | None = None,
    sort: str = "newest",
    limit: int = 50,
    offset: int = 0,
) -> list[Product]:
    stmt = select(Product).where(visible(Product.id, "products")).options(*_product_load_options())

    if public_only:
        stmt = stmt.join(Category, Product.category_id == Category.id).where(Category.is_active.is_(True))

    if category_slug and not category_id:
        cat = await get_category_by_slug(session, category_slug)
        category_id = cat.id
    if category_id:
        stmt = stmt.where(Product.category_id == category_id)
    if status_filter:
        stmt = stmt.where(Product.status == status_filter)
    if is_combo is not None:
        stmt = stmt.where(Product.is_combo.is_(is_combo))
    if pet_type:
        stmt = stmt.where(Product.pet_type.in_([pet_type, "both"]))
    if brand:
        stmt = stmt.where(Product.brand.ilike(brand))
    if life_stage:
        stmt = stmt.where(Product.life_stage.in_([life_stage, "all"]))
    if q:
        # Normalize both sides in PostgreSQL; unaccent is installed by the base schema.
        term = func.unaccent(f"%{q.strip()}%")
        stmt = stmt.where(
            or_(
                func.unaccent(Product.name).ilike(term),
                func.unaccent(Product.brand).ilike(term),
                func.unaccent(Product.slug).ilike(term),
                select(ProductVariant.id).where(
                    ProductVariant.product_id == Product.id,
                    ProductVariant.is_active.is_(True),
                    func.unaccent(ProductVariant.sku).ilike(term),
                ).exists(),
            )
        )

    eligible = [ProductVariant.product_id == Product.id, ProductVariant.is_active.is_(True)]
    if min_price is not None:
        eligible.append(ProductVariant.price >= min_price)
    if max_price is not None:
        eligible.append(ProductVariant.price <= max_price)
    if in_stock:
        eligible.append(ProductVariant.cached_available_qty > 0)
    if min_price is not None or max_price is not None or in_stock:
        # EXISTS avoids duplicate product rows consuming the page limit.
        stmt = stmt.where(select(ProductVariant.id).where(*eligible).exists())
    display_price = select(func.min(ProductVariant.price)).where(
        ProductVariant.product_id == Product.id, ProductVariant.is_active.is_(True)
    ).correlate(Product).scalar_subquery()
    if sort in ("price_asc", "price_desc"):
        price_order = display_price.asc() if sort == "price_asc" else display_price.desc()
        stmt = stmt.order_by(price_order.nulls_last(), Product.id)
    elif sort == "bestseller":
        stmt = stmt.order_by(Product.total_sold.desc(), Product.created_at.desc(), Product.id)
    else:
        stmt = stmt.order_by(Product.created_at.desc(), Product.id)

    stmt = stmt.limit(limit).offset(offset)
    result = await session.execute(stmt)
    products = list(result.scalars().unique().all())

    return products


async def product_stock_snapshot(session: AsyncSession, product_id: UUID) -> list[dict]:
    product = await get_product(session, product_id)
    is_combo = bool(getattr(product, "is_combo", False))
    combo_avail: int | None = None
    if is_combo:
        if session is not None and hasattr(session, "execute"):
            specs = (await load_combo_specs_map(session, [product.id])).get(product.id, [])
            combo_avail = compute_combo_available_qty(specs)
        else:
            combo_avail = compute_loaded_combo_qty(product)
    return [
        {
            "variant_id": str(v.id),
            "title": v.title,
            "unit": v.options.get("unit") or "cái",
            "sku": v.sku,
            "low_stock_threshold": getattr(v, "low_stock_threshold", 5),
            "cached_available_qty": combo_avail if combo_avail is not None else v.cached_available_qty,
            "nearest_expiry_date": v.nearest_expiry_date.isoformat()
            if v.nearest_expiry_date
            else None,
            "price": v.price,
            "compare_at_price": v.compare_at_price,
            "is_active": v.is_active,
        }
        for v in product.variants
    ]


def mask_reviewer_name(name: str) -> str:
    cleaned = (name or "").strip()
    if not cleaned:
        return "Khách ***"
    parts = cleaned.split()
    if len(parts) == 1:
        word = parts[0]
        if word.endswith("***"):
            return word
        return f"{word[0]}***"
    second = parts[1]
    if second.startswith("*"):
        return f"{parts[0]} ***"
    return f"{parts[0]} {second[0]}***"


async def list_public_product_reviews(
    session: AsyncSession, product_id: UUID, *, limit: int = 20
) -> ProductReviewsOut:
    stats_row = (
        await session.execute(
            select(func.count(Review.id), func.avg(Review.rating)).where(
                Review.product_id == product_id,
                Review.is_approved.is_(True),
            )
        )
    ).one()
    total_count = int(stats_row[0] or 0)
    avg_val = stats_row[1]
    average = round(float(avg_val), 1) if total_count > 0 and avg_val is not None else 0.0
    if total_count == 0:
        return ProductReviewsOut(average=0.0, count=0, items=[])

    stmt = (
        select(Review)
        .where(Review.product_id == product_id, Review.is_approved.is_(True))
        .order_by(Review.created_at.desc(), Review.id.desc())
        .limit(limit)
    )
    rows = (await session.scalars(stmt)).all()
    items = [
        PublicReviewItemOut(
            id=r.id,
            reviewer_name=mask_reviewer_name(r.reviewer_name),
            rating=r.rating,
            content=r.content,
            created_at=r.created_at,
        )
        for r in rows
    ]
    return ProductReviewsOut(average=average, count=total_count, items=items)


async def create_product(session: AsyncSession, data: ProductCreate) -> Product:
    existing = await session.scalar(select(Product).where(Product.slug == data.slug))
    if existing:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Sản phẩm này đã tồn tại. Vui lòng đặt tên khác.")
    cat = await session.get(Category, data.category_id)
    if not cat:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Danh mục đã chọn không hợp lệ.")

    payload = data.model_dump(exclude={"variants"})
    product = Product(**payload)
    session.add(product)
    await session.flush()

    for v in data.variants:
        session.add(ProductVariant(product_id=product.id, **v.model_dump()))
    await session.flush()
    return await get_product(session, product.id)


async def update_product(
    session: AsyncSession, product_id: UUID, data: ProductUpdate
) -> Product:
    product = await get_product(session, product_id)
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(product, k, v)
    await session.flush()
    if hasattr(session, "execute") and not getattr(product, "is_combo", False):
        await refresh_combos_for_component_product(session, product.id)

    await session.refresh(product, attribute_names=["updated_at"])
    return await get_product(session, product.id)


async def create_variant(
    session: AsyncSession, product_id: UUID, data: VariantCreate
) -> ProductVariant:
    product = await get_product(session, product_id)
    existing = await session.scalar(
        select(ProductVariant).where(ProductVariant.sku == data.sku)
    )
    if existing:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Mã hàng đã tồn tại.")
    variant = ProductVariant(product_id=product.id, **data.model_dump())
    session.add(variant)
    await session.flush()
    return variant


async def update_variant(
    session: AsyncSession, variant_id: UUID, data: VariantUpdate
) -> tuple[ProductVariant, str]:
    """Returns (variant, product_slug) — price/stock changes trigger ISR revalidate."""
    variant = await session.get(ProductVariant, variant_id)
    if not variant:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy mẫu sản phẩm.")
    product = await session.get(Product, variant.product_id)
    if not product:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Không tìm thấy sản phẩm.")

    changes = data.model_dump(exclude_unset=True)
    if "price" in changes or "compare_at_price" in changes:
        price = changes.get("price", variant.price)
        original = changes.get("compare_at_price", variant.compare_at_price)
        if price is None or (original is not None and original < price):
            raise HTTPException(422, "Giá gốc phải lớn hơn hoặc bằng giá bán hiện tại. Để trống giá gốc nếu không giảm giá.")
    for k, v in changes.items():
        setattr(variant, k, v)
    await session.flush()
    if hasattr(session, "execute"):
        await refresh_combos_for_component_variants(session, [variant.id])
    await session.refresh(variant)
    return variant, product.slug


async def replace_product_images(
    session: AsyncSession, product_id: UUID, images: list[ProductImageUpdateIn]
) -> list[ProductImage]:
    product = await get_product(session, product_id)
    if len(images) > 20:
        raise HTTPException(422, "Mỗi sản phẩm tối đa 20 ảnh")
    existing = {image.storage_key: image for image in product.images if image.storage_key}
    # Only attach objects already uploaded to this product; never accept arbitrary bucket keys.
    for image in images:
        if image.storage_key and image.storage_key not in existing:
            raise HTTPException(422, "Ảnh chưa được tải lên cho sản phẩm này")
        if not image.storage_key:
            previous = next((row for row in product.images if row.r2_url == image.r2_url), None)
            if not previous:
                raise HTTPException(422, "Vui lòng tải ảnh lên; chỉ giữ lại liên kết cũ đã có")
            image.storage_key = previous.storage_key
    session.info["removed_product_keys"] = set(existing) - {image.storage_key for image in images}
    await session.execute(
        text("""
            DELETE FROM product_images WHERE product_id = :pid
        """),
        {"pid": product_id},
    )
    out: list[ProductImage] = []
    for idx, img in enumerate(images):
        pi = ProductImage(
            product_id=product_id,
            variant_id=img.variant_id,
            storage_key=img.storage_key,
            legacy_url=None if img.storage_key else img.r2_url,
            alt_text=img.alt_text,
            sort_order=img.sort_order if img.sort_order != 0 else idx,
        )
        session.add(pi)
        out.append(pi)
    await session.flush()
    return out
