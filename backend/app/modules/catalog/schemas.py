from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator


class PetType(StrEnum):
    dog = "dog"
    cat = "cat"
    both = "both"


class LifeStage(StrEnum):
    baby = "baby"
    adult = "adult"
    senior = "senior"
    all = "all"


class ProductStatus(StrEnum):
    draft = "draft"
    active = "active"
    hidden = "hidden"


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    slug: str = Field(min_length=1, max_length=150)
    parent_id: UUID | None = None
    sort_order: int = 0
    is_active: bool = True
    show_in_nav: bool = False


class CategoryUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=150)
    slug: str | None = Field(default=None, min_length=1, max_length=150)
    parent_id: UUID | None = None
    sort_order: int | None = None
    is_active: bool | None = None
    show_in_nav: bool | None = None
    background_image_key: str | None = None

    @model_validator(mode="after")
    def check_background_key(self):
        key = self.background_image_key
        if key is not None and not key.startswith("category-backgrounds/"):
            raise ValueError("Mã ảnh nền danh mục không hợp lệ.")
        if key is not None and len(key) != len("category-backgrounds/") + 32 + len(".jpg"):
            raise ValueError("Mã ảnh nền danh mục không hợp lệ.")
        return self


class CategoryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    parent_id: UUID | None
    name: str
    slug: str
    sort_order: int
    is_active: bool
    show_in_nav: bool
    background_image_key: str | None = None
    background_image_url: str | None = None
    created_at: datetime


class VariantCreate(BaseModel):
    sku: str = Field(min_length=1, max_length=100)
    title: str = Field(min_length=1, max_length=150)
    options: dict = Field(default_factory=dict)
    price: int = Field(ge=0, description="VNĐ")
    compare_at_price: int | None = Field(default=None, ge=0)
    weight_grams: int = Field(default=500, gt=0)
    length_cm: int = Field(default=10, gt=0)
    width_cm: int = Field(default=10, gt=0)
    height_cm: int = Field(default=10, gt=0)
    low_stock_threshold: int = 5
    cached_available_qty: int = Field(default=0, ge=0)
    nearest_expiry_date: date | None = None
    sort_order: int = 0
    is_active: bool = True
    warehouse_sku_id: UUID | None = None


    @field_validator("compare_at_price")
    @classmethod
    def check_original_price(cls, value: int | None, info: ValidationInfo):
        price = info.data.get("price")
        if value is not None and price is not None and value < price:
            raise ValueError("Giá gốc phải lớn hơn hoặc bằng giá bán hiện tại. Nếu không giảm giá, hãy để trống ô này.")
        return value


class VariantUpdate(BaseModel):
    sku: str | None = Field(default=None, min_length=1, max_length=100)
    title: str | None = Field(default=None, min_length=1, max_length=150)
    options: dict | None = None
    price: int | None = Field(default=None, ge=0)
    compare_at_price: int | None = Field(default=None, ge=0)
    weight_grams: int | None = Field(default=None, gt=0)
    length_cm: int | None = Field(default=None, gt=0)
    width_cm: int | None = Field(default=None, gt=0)
    height_cm: int | None = Field(default=None, gt=0)
    low_stock_threshold: int | None = None
    cached_available_qty: int | None = Field(default=None, ge=0)
    nearest_expiry_date: date | None = None
    sort_order: int | None = None
    is_active: bool | None = None
    warehouse_sku_id: UUID | None = None


class VariantReorderIn(BaseModel):
    variant_ids: list[UUID] = Field(min_length=1)


class VariantOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    product_id: UUID
    sku: str
    title: str
    options: dict
    price: int
    compare_at_price: int | None
    weight_grams: int
    length_cm: int
    width_cm: int
    height_cm: int
    low_stock_threshold: int
    cached_available_qty: int
    nearest_expiry_date: date | None
    sort_order: int = 0
    is_active: bool
    warehouse_sku_id: UUID | None = None
    created_at: datetime
    updated_at: datetime


class ProductCreate(BaseModel):
    category_id: UUID
    name: str = Field(min_length=1, max_length=255)
    slug: str = Field(min_length=1, max_length=255)
    brand: str | None = None
    pet_type: PetType
    life_stage: LifeStage | None = None
    has_expiry: bool = False
    requires_print_text: bool = False
    print_text_max_length: int = Field(default=30, ge=1, le=100)
    short_description: str | None = None
    description: str | None = None
    attributes: dict = Field(default_factory=dict)
    seo_title: str | None = None
    seo_description: str | None = None
    status: ProductStatus = ProductStatus.draft
    variants: list[VariantCreate] = Field(default_factory=list)


class ProductUpdate(BaseModel):
    category_id: UUID | None = None
    name: str | None = Field(default=None, min_length=1, max_length=255)
    slug: str | None = Field(default=None, min_length=1, max_length=255)
    brand: str | None = None
    pet_type: PetType | None = None
    life_stage: LifeStage | None = None
    has_expiry: bool | None = None
    requires_print_text: bool | None = None
    print_text_max_length: int | None = Field(default=None, ge=1, le=100)
    short_description: str | None = None
    description: str | None = None
    attributes: dict | None = None
    seo_title: str | None = None
    seo_description: str | None = None
    status: ProductStatus | None = None


class ProductImageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    product_id: UUID
    variant_id: UUID | None
    r2_url: str
    storage_key: str | None = None
    alt_text: str | None
    sort_order: int
    created_at: datetime


class ProductImageUpdateIn(BaseModel):
    r2_url: str = ""
    storage_key: str | None = Field(default=None, pattern=r"^products/[A-Za-z0-9_-]{32}\.jpg$")
    alt_text: str | None = None
    variant_id: UUID | None = None
    sort_order: int = 0


class ComboComponentPublicOut(BaseModel):
    component_id: UUID
    product_name: str
    product_slug: str
    variant_title: str
    qty: int
    image: str | None = None
    requires_print_text: bool = False
    print_text_max_length: int = 30


class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    category_id: UUID
    name: str
    slug: str
    brand: str | None
    pet_type: str
    life_stage: str | None
    has_expiry: bool
    is_combo: bool = False
    requires_print_text: bool = False
    print_text_max_length: int = 30
    short_description: str | None
    description: str | None
    video_url: str | None = None
    gallery_video_url: str | None = None
    attributes: dict
    seo_title: str | None
    seo_description: str | None
    rating_avg: Decimal
    rating_count: int
    total_sold: int
    status: str
    created_at: datetime
    updated_at: datetime
    variants: list[VariantOut] = Field(default_factory=list)
    images: list[ProductImageOut] = Field(default_factory=list)
    combo_components: list[ComboComponentPublicOut] = Field(default_factory=list)


class StockVariantOut(BaseModel):
    variant_id: str
    title: str
    unit: str
    sku: str
    low_stock_threshold: int = 5
    cached_available_qty: int
    nearest_expiry_date: str | None = None
    price: int
    compare_at_price: int | None = None
    is_active: bool


class ProductStockOut(BaseModel):
    product_id: str
    variants: list[StockVariantOut] = Field(default_factory=list)


class PublicReviewItemOut(BaseModel):
    id: UUID
    reviewer_name: str
    rating: int = Field(ge=1, le=5)
    content: str | None = None
    created_at: datetime


class ProductReviewsOut(BaseModel):
    average: float
    count: int
    items: list[PublicReviewItemOut] = Field(default_factory=list)
