from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    SmallInteger,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    parent_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("categories.id", ondelete="SET NULL")
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    slug: Mapped[str] = mapped_column(String(150), unique=True, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    show_in_nav: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    background_image_key: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    products: Mapped[list[Product]] = relationship(back_populates="category")


class Product(Base):
    __tablename__ = "products"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    category_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("categories.id"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    brand: Mapped[str | None] = mapped_column(String(100))
    pet_type: Mapped[str] = mapped_column(String(20), nullable=False)
    life_stage: Mapped[str | None] = mapped_column(String(30))
    has_expiry: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    requires_print_text: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    print_text_max_length: Mapped[int] = mapped_column(
        Integer, nullable=False, default=30, server_default="30"
    )
    is_combo: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    short_description: Mapped[str | None] = mapped_column(String(500))
    description: Mapped[str | None] = mapped_column(Text)
    video_storage_key: Mapped[str | None] = mapped_column(Text)
    gallery_video_storage_key: Mapped[str | None] = mapped_column(Text)

    @property
    def video_url(self) -> str | None:
        if not self.video_storage_key:
            return None
        from app.modules.catalog.video import video_url
        return video_url(self.video_storage_key)

    @property
    def gallery_video_url(self) -> str | None:
        if not self.gallery_video_storage_key:
            return None
        from app.modules.catalog.video import video_url
        return video_url(self.gallery_video_storage_key)

    attributes: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default="{}")
    seo_title: Mapped[str | None] = mapped_column(String(255))
    seo_description: Mapped[str | None] = mapped_column(String(500))
    rating_avg: Mapped[Decimal] = mapped_column(Numeric(3, 2), nullable=False, default=Decimal("0"))
    rating_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_sold: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    category: Mapped[Category] = relationship(back_populates="products")
    variants: Mapped[list[ProductVariant]] = relationship(
        back_populates="product",
        cascade="all, delete-orphan",
        order_by="ProductVariant.sort_order, ProductVariant.created_at, ProductVariant.id",
    )
    images: Mapped[list[ProductImage]] = relationship(
        back_populates="product", cascade="all, delete-orphan"
    )
    combo_items: Mapped[list[ComboComponent]] = relationship(
        "ComboComponent",
        foreign_keys="[ComboComponent.combo_product_id]",
        back_populates="combo_product",
        cascade="all, delete-orphan",
        order_by="ComboComponent.sort_order",
    )

    @property
    def combo_components(self) -> list[dict]:
        if not self.is_combo:
            return []
        loaded = self.__dict__.get("combo_items") or []
        out: list[dict] = []
        for comp in sorted(loaded, key=lambda c: (c.sort_order, str(c.id))):
            variant = comp.__dict__.get("component_variant")
            if not variant:
                continue
            cprod = variant.__dict__.get("product")
            if not cprod:
                continue
            cimages = sorted(
                cprod.__dict__.get("images") or [],
                key=lambda i: (i.sort_order, i.created_at),
            )
            img = next((i for i in cimages if i.variant_id == variant.id), None)
            if img is None:
                img = next((i for i in cimages if i.variant_id is None), None)
            if img is None and cimages:
                img = cimages[0]
            out.append(
                {
                    "component_id": comp.id,
                    "component_variant_id": variant.id,
                    "product_name": cprod.name,
                    "product_slug": cprod.slug,
                    "variant_title": variant.title,
                    "qty": comp.qty,
                    "image": img.r2_url if img else None,
                    "requires_print_text": bool(cprod.requires_print_text),
                    "print_text_max_length": int(cprod.print_text_max_length or 30),
                }
            )
        return out


class ProductVariant(Base):
    __tablename__ = "product_variants"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), nullable=False
    )
    sku: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    warehouse_sku_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("warehouse_skus.id", ondelete="SET NULL"), unique=True
    )
    title: Mapped[str] = mapped_column(String(150), nullable=False)
    options: Mapped[dict] = mapped_column(JSONB, nullable=False, server_default="{}")
    price: Mapped[int] = mapped_column(BigInteger, nullable=False)
    compare_at_price: Mapped[int | None] = mapped_column(BigInteger)
    weight_grams: Mapped[int] = mapped_column(Integer, nullable=False)
    length_cm: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    width_cm: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    height_cm: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    low_stock_threshold: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    cached_available_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    nearest_expiry_date: Mapped[date | None] = mapped_column(Date)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    product: Mapped[Product] = relationship(back_populates="variants")


class ProductImage(Base):
    __tablename__ = "product_images"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), nullable=False
    )
    variant_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("product_variants.id", ondelete="SET NULL")
    )
    legacy_url: Mapped[str | None] = mapped_column("r2_url", Text, nullable=True)
    storage_key: Mapped[str | None] = mapped_column(Text)

    @property
    def r2_url(self) -> str:
        from app.core.storage import public_url
        return public_url(self.storage_key) if self.storage_key else (self.legacy_url or "")

    alt_text: Mapped[str | None] = mapped_column(String(255))
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    product: Mapped[Product] = relationship(back_populates="images")


class Review(Base):
    __tablename__ = "reviews"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), nullable=False
    )
    order_item_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("order_items.id"), unique=True, nullable=False
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    reviewer_name: Mapped[str] = mapped_column(String(150), nullable=False)
    rating: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    content: Mapped[str | None] = mapped_column(Text)
    image_urls: Mapped[list] = mapped_column(JSONB, nullable=False, server_default="[]")
    is_approved: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    approved_by: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class ProductVideoUpload(Base):
    __tablename__ = "product_video_uploads"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    product_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    storage_key: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ComboComponent(Base):
    __tablename__ = "combo_components"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    combo_product_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True
    )
    component_variant_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("product_variants.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    qty: Mapped[int] = mapped_column(Integer, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    combo_product: Mapped[Product] = relationship(
        "Product", foreign_keys=[combo_product_id], back_populates="combo_items"
    )
    component_variant: Mapped[ProductVariant] = relationship(
        "ProductVariant", foreign_keys=[component_variant_id]
    )
