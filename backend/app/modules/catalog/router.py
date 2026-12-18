from __future__ import annotations

from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import require_shop_staff as require_staff_user
from app.core.deps import require_warehouse_or_owner
from app.models.catalog import Category
from app.models.user import User
from app.modules.catalog import service
from app.modules.catalog.schemas import (
    CategoryCreate,
    CategoryOut,
    CategoryUpdate,
    ProductCreate,
    ProductImageOut,
    ProductImageUpdateIn,
    ProductOut,
    ProductReviewsOut,
    ProductStockOut,
    ProductUpdate,
    VariantCreate,
    VariantOut,
    VariantReorderIn,
    VariantUpdate,
)

router = APIRouter(prefix="/api/v1", tags=["catalog"])


def _category_out(cat: Category) -> CategoryOut:
    from app.modules.catalog.video import video_url as public_url

    out = CategoryOut.model_validate(cat)
    key = cat.background_image_key
    return out.model_copy(update={"background_image_url": public_url(key) if key else None})


@router.get("/admin/catalog/categories", dependencies=[Depends(require_staff_user)], response_model=list[CategoryOut])
@router.get("/categories", response_model=list[CategoryOut])
async def list_categories(
    request: Request,
    active_only: bool = False,
    session: AsyncSession = Depends(get_db),
) -> list[CategoryOut]:
    cats = await service.list_categories(session, active_only=active_only if request.url.path.startswith("/api/v1/admin/") else True)
    return [_category_out(c) for c in cats]


@router.get("/categories/by-slug/{slug}", response_model=CategoryOut)
async def get_category_by_slug(
    slug: str,
    session: AsyncSession = Depends(get_db),
) -> CategoryOut:
    cat = await service.get_category_by_slug(session, slug)
    if not cat.is_active:
        raise HTTPException(404, "Không tìm thấy danh mục.")
    await session.commit()
    return _category_out(cat)


@router.post("/categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
async def create_category(
    body: CategoryCreate,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> CategoryOut:
    cat = await service.create_category(session, body)
    await session.commit()
    return _category_out(cat)


@router.patch("/categories/{category_id}", response_model=CategoryOut)
async def update_category(
    category_id: UUID,
    body: CategoryUpdate,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> CategoryOut:
    cat = await service.update_category(session, category_id, body)
    await session.commit()
    return _category_out(cat)


@router.post(
    "/admin/catalog/categories/{category_id}/background-image",
    status_code=status.HTTP_201_CREATED,
)
async def upload_category_background(
    category_id: UUID,
    file: UploadFile = File(...),
    user: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
):
    from uuid import uuid4

    from starlette.concurrency import run_in_threadpool

    from app.core.rate_limit import enforce_rate_limit
    from app.modules.catalog.video import video_storage
    from app.modules.catalog.video import video_url as public_url
    from app.modules.community.upload_service import FORMATS, transform_image

    cat = await session.get(Category, category_id)
    if not cat:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Không tìm thấy danh mục.")
    await enforce_rate_limit(key=f"category-bg:upload:{user.id}", limit=40, window_seconds=3600)
    if file.content_type not in FORMATS:
        raise HTTPException(422, "Chỉ nhận ảnh JPG, PNG hoặc WebP.")
    raw = await file.read(5_000_001)
    if not raw or len(raw) > 5_000_000:
        raise HTTPException(413, "Ảnh cần có dung lượng từ 1 byte đến 5 MB.")
    data, width, height = await run_in_threadpool(transform_image, raw, file.content_type)
    key = f"category-backgrounds/{uuid4().hex}.jpg"
    try:
        storage = video_storage()
        await run_in_threadpool(storage.put, key, data, public=True)
        url = public_url(key)
    except Exception as exc:
        raise HTTPException(503, "Chưa tải được ảnh lên kho lưu trữ. Vui lòng thử lại.") from exc
    cat.background_image_key = key
    await session.commit()
    return {"image_key": key, "image_url": url, "width": width, "height": height}


@router.get("/admin/catalog/products", dependencies=[Depends(require_staff_user)], response_model=list[ProductOut])
@router.get("/products", response_model=list[ProductOut])
async def list_products(
    request: Request,
    category_id: UUID | None = None,
    category_slug: str | None = None,
    status_filter: str | None = Query(default=None, alias="status"),
    pet_type: str | None = Query(default=None, pattern="^(dog|cat|both)$"),
    brand: str | None = None,
    q: str | None = Query(default=None, max_length=100),
    min_price: int | None = Query(default=None, ge=0),
    max_price: int | None = Query(default=None, ge=0),
    life_stage: str | None = Query(default=None, max_length=30),
    in_stock: bool = False,
    is_combo: bool | None = None,
    sort: str = Query(default="newest", pattern="^(newest|price_asc|price_desc|bestseller|featured)$"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    session: AsyncSession = Depends(get_db),
) -> list[ProductOut]:
    if min_price is not None and max_price is not None and min_price > max_price:
        raise HTTPException(422, "Giá thấp nhất cần nhỏ hơn hoặc bằng giá cao nhất.")
    products = await service.list_products(
        session,
        category_id=category_id,
        category_slug=category_slug,
        status_filter=status_filter if request.url.path.startswith("/api/v1/admin/") else "active",
        public_only=not request.url.path.startswith("/api/v1/admin/"),
        pet_type=pet_type,
        brand=brand,
        q=q,
        min_price=min_price,
        max_price=max_price,
        life_stage=life_stage,
        in_stock=in_stock,
        is_combo=is_combo,
        sort=sort,
        limit=limit,
        offset=offset,
    )
    return [service.to_product_out(p) for p in products]


@router.get("/products/by-slug/{slug}", response_model=ProductOut)
async def get_product_by_slug(
    slug: str,
    session: AsyncSession = Depends(get_db),
) -> ProductOut:
    product = await service.get_product_by_slug(session, slug)
    await require_public_product(session, product)
    return service.to_product_out(product)


@router.get("/products/{product_id}", response_model=ProductOut)
async def get_product(
    product_id: UUID,
    session: AsyncSession = Depends(get_db),
) -> ProductOut:
    product = await service.get_product(session, product_id)
    await require_public_product(session, product)
    return service.to_product_out(product)


@router.get("/products/{slug}/reviews", response_model=ProductReviewsOut)
async def get_product_reviews(
    slug: str,
    session: AsyncSession = Depends(get_db),
) -> ProductReviewsOut:
    product = await service.get_product_by_slug(session, slug)
    await require_public_product(session, product)
    return await service.list_public_product_reviews(session, product.id, limit=20)


@router.get("/products/{product_id}/stock", response_model=ProductStockOut)
async def get_product_stock(
    product_id: UUID,
    response: Response,
    session: AsyncSession = Depends(get_db),
) -> ProductStockOut:
    """Tồn kho / HSD gần nhất — cache ngắn ≤ 30s cho hộp biến thể trên storefront."""
    await require_public_product(session, await service.get_product(session, product_id))
    rows = await service.product_stock_snapshot(session, product_id)
    response.headers["Cache-Control"] = "public, max-age=30"
    return ProductStockOut(product_id=str(product_id), variants=rows)


@router.post("/products", response_model=ProductOut, status_code=status.HTTP_201_CREATED)
async def create_product(
    body: ProductCreate,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> ProductOut:
    product = await service.create_product(session, body)
    # Public cache hooks run after this commit.
    await session.commit()
    return service.to_product_out(product)


@router.patch("/products/{product_id}", response_model=ProductOut)
async def update_product(
    product_id: UUID,
    body: ProductUpdate,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> ProductOut:
    product = await service.update_product(session, product_id, body)
    await session.commit()
    return service.to_product_out(product)


@router.get("/products/{product_id}/images", response_model=list[ProductImageOut])
async def list_product_images(
    product_id: UUID,
    session: AsyncSession = Depends(get_db),
) -> list[ProductImageOut]:
    product = await service.get_product(session, product_id)
    await require_public_product(session, product)
    return [ProductImageOut.model_validate(img) for img in product.images]


@router.put("/admin/products/{product_id}/images", response_model=list[ProductImageOut])
async def update_product_images(
    product_id: UUID,
    body: list[ProductImageUpdateIn],
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> list[ProductImageOut]:
    images = await service.replace_product_images(session, product_id, body)
    await session.commit()
    from starlette.concurrency import run_in_threadpool

    from app.core.storage import get_storage
    for key in session.info.pop("removed_product_keys", set()):
        # Deletion happens only after the database transaction succeeds.
        await run_in_threadpool(get_storage().delete, key, public=True)
    return [ProductImageOut.model_validate(img) for img in images]


@router.post(
    "/products/{product_id}/variants",
    response_model=VariantOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_variant(
    product_id: UUID,
    body: VariantCreate,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> VariantOut:
    variant = await service.create_variant(session, product_id, body)
    await session.commit()
    return VariantOut.model_validate(variant)


@router.patch("/variants/{variant_id}", response_model=VariantOut)
async def update_variant(
    variant_id: UUID,
    body: VariantUpdate,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> VariantOut:
    variant, _product_slug = await service.update_variant(session, variant_id, body)
    await session.commit()
    return VariantOut.model_validate(variant)


@router.put("/products/{product_id}/variants/reorder", response_model=list[VariantOut])
async def reorder_variants(
    product_id: UUID,
    body: VariantReorderIn,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> list[VariantOut]:
    variants = await service.reorder_variants(session, product_id, body.variant_ids)
    await session.commit()
    return [VariantOut.model_validate(v) for v in variants]


@router.delete("/variants/{variant_id}")
async def delete_variant(
    variant_id: UUID,
    staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> dict:
    result = await service.delete_variant(session, variant_id, staff.id)
    await session.commit()
    return result


@router.get("/products/{product_id}/variants/archived", response_model=list[VariantOut])
async def list_archived_variants(
    product_id: UUID,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> list[VariantOut]:
    variants = await service.list_archived_variants(session, product_id)
    return [VariantOut.model_validate(v) for v in variants]


@router.post("/variants/{variant_id}/restore", response_model=VariantOut)
async def restore_variant(
    variant_id: UUID,
    _staff: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
) -> VariantOut:
    variant = await service.restore_variant(session, variant_id)
    await session.commit()
    return VariantOut.model_validate(variant)


async def require_public_product(session, product):
    category = await session.get(Category, product.category_id)
    if product.status != "active" or not category or not category.is_active:
        raise HTTPException(404, "Không tìm thấy sản phẩm.")


@router.post("/admin/products/{product_id}/images/upload", response_model=ProductImageOut, status_code=201)
async def upload_product_image(
    product_id: UUID,
    variant_id: UUID | None = None,
    file: UploadFile = File(...),
    user: User = Depends(require_warehouse_or_owner),
    session: AsyncSession = Depends(get_db),
):
    import secrets

    from sqlalchemy import func, select
    from starlette.concurrency import run_in_threadpool

    from app.core.config import get_settings
    from app.core.storage import get_storage
    from app.models.catalog import ProductImage
    from app.modules.community.upload_service import FORMATS, transform_image

    product = await service.get_product(session, product_id)
    if variant_id is not None and variant_id not in {v.id for v in product.variants}:
        raise HTTPException(422, "Phân loại không thuộc sản phẩm này.")
    if len(product.images) >= 20:
        raise HTTPException(422, "Mỗi sản phẩm tối đa 20 ảnh")
    from app.core.rate_limit import enforce_rate_limit
    await enforce_rate_limit(key="product:image-upload:" + str(user.id), limit=60, window_seconds=3600)
    maximum = get_settings().max_community_upload_bytes
    raw = await file.read(maximum + 1)
    if len(raw) > maximum:
        raise HTTPException(413, "Ảnh vượt quá 5 MB")
    if file.content_type not in FORMATS:
        raise HTTPException(422, "Chỉ nhận JPEG, PNG hoặc WebP")
    data, _, _ = await run_in_threadpool(transform_image, raw, file.content_type)
    key = "products/" + secrets.token_urlsafe(24) + ".jpg"
    storage = get_storage()
    await run_in_threadpool(storage.put, key, data, public=True)
    order = await session.scalar(select(func.max(ProductImage.sort_order)).where(ProductImage.product_id == product_id))
    image = ProductImage(
        product_id=product_id,
        variant_id=variant_id,
        storage_key=key,
        sort_order=(order or 0) + 1,
    )
    session.add(image)
    try:
        await session.flush()
        result = ProductImageOut.model_validate(image)
        await session.commit()
    except Exception:
        await run_in_threadpool(storage.delete, key, public=True)
        raise
    return result


@router.get("/media/products/{filename}")
async def local_product_image(filename: str, session: AsyncSession = Depends(get_db)):
    import re

    from sqlalchemy import select

    from app.core.storage import media_response
    from app.models.catalog import ProductImage
    if not re.fullmatch(r"[A-Za-z0-9_-]{32}\.jpg", filename):
        raise HTTPException(404, "Không tìm thấy ảnh")
    key = "products/" + filename
    if not await session.scalar(select(ProductImage.id).where(ProductImage.storage_key == key).limit(1)):
        raise HTTPException(404, "Không tìm thấy ảnh")
    return await media_response(key, public=True)


# Dedicated R2 video endpoints; images keep their existing storage backend.
from app.modules.catalog.video import router as video_router  # noqa: E402

router.include_router(video_router)
