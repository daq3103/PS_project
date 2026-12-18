from sqlalchemy import BigInteger, Boolean, CheckConstraint, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class ShopNavigationSettings(Base):
    __tablename__ = "shop_navigation_settings"
    __table_args__ = (CheckConstraint("id = 1", name="ck_shop_navigation_singleton"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    items: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)


class ShopShippingSettings(Base):
    __tablename__ = "shop_shipping_settings"
    __table_args__ = (CheckConstraint("id = 1", name="ck_shop_shipping_singleton"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    shipping_base_fee: Mapped[int] = mapped_column(BigInteger, nullable=False)
    shipping_per_kg_fee: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)


class HomeBannerSettings(Base):
    __tablename__ = "home_banner_settings"
    __table_args__ = (CheckConstraint("id = 1", name="ck_home_banner_singleton"),
                      CheckConstraint("interval_seconds BETWEEN 2 AND 60", name="ck_home_banner_interval"))

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    interval_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    slides: Mapped[list[dict]] = mapped_column(JSONB, nullable=False, default=list)


class SiteThemeSettings(Base):
    __tablename__ = "site_theme_settings"
    __table_args__ = (CheckConstraint("id = 1", name="ck_site_theme_singleton"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    storefront_theme: Mapped[str] = mapped_column(String(32), nullable=False, default="forest")
    admin_theme: Mapped[str] = mapped_column(String(32), nullable=False, default="forest")
    seasonal_theme: Mapped[str] = mapped_column(String(32), nullable=False, default="none")
    seasonal_banner_text: Mapped[str | None] = mapped_column(String(200), nullable=True)
    seasonal_banner_href: Mapped[str | None] = mapped_column(String(300), nullable=True)
