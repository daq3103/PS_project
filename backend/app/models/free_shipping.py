from sqlalchemy import JSON, Boolean, CheckConstraint, Integer
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class FreeShippingRule(Base):
    __tablename__ = "free_shipping_rules"
    __table_args__ = (CheckConstraint("minimum_subtotal >= 0", name="ck_free_shipping_minimum"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False)
    minimum_subtotal: Mapped[int] = mapped_column(Integer, nullable=False)
    areas: Mapped[list[dict]] = mapped_column(JSON, nullable=False)
