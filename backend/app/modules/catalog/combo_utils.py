"""Pure print-text validation and combo stock/order-expansion helpers, plus DB loaders."""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.catalog import ComboComponent, Product, ProductImage, ProductVariant

_WHITESPACE_RE = re.compile(r"\s+")


@dataclass(frozen=True)
class ComponentSpec:
    component_id: UUID
    product_id: UUID
    variant_id: UUID
    product_name: str
    product_slug: str
    variant_title: str
    sku: str
    qty: int
    unit_price: int
    weight_grams: int
    available_qty: int
    variant_is_active: bool
    product_is_active: bool
    requires_print_text: bool = False
    print_text_max_length: int = 30
    image: str | None = None
    sort_order: int = 0


def sanitize_print_text(raw: str | None) -> str:
    """Strip, remove control/format characters, and collapse whitespace."""
    if raw is None:
        return ""
    cleaned_chars: list[str] = []
    for ch in str(raw):
        if ch in ("\r", "\n", "\t"):
            cleaned_chars.append(" ")
            continue
        cat = unicodedata.category(ch)
        if cat.startswith("C"):
            continue
        cleaned_chars.append(ch)
    return _WHITESPACE_RE.sub(" ", "".join(cleaned_chars)).strip()


def validate_product_print_text(
    raw: str | None,
    *,
    requires_print_text: bool,
    max_length: int = 30,
    component_name: str | None = None,
) -> str | None:
    """Validate and normalize print_text for a product or combo component."""
    if not requires_print_text:
        return None
    cleaned = sanitize_print_text(raw)
    if not cleaned:
        detail = (
            f"Vui lòng nhập nội dung cần in cho {component_name}"
            if component_name
            else "Vui lòng nhập nội dung cần in"
        )
        raise HTTPException(422, detail=detail)
    limit = max(1, min(100, int(max_length or 30)))
    if len(cleaned) > limit:
        detail = (
            f"Nội dung cần in cho {component_name} tối đa {limit} ký tự."
            if component_name
            else f"Nội dung cần in tối đa {limit} ký tự."
        )
        raise HTTPException(422, detail=detail)
    return cleaned


def _component_display_label(spec: ComponentSpec, duplicate_names: set[str]) -> str:
    if spec.product_name in duplicate_names and spec.variant_title and spec.variant_title != "Mặc định":
        return f"{spec.product_name} ({spec.variant_title})"
    return spec.product_name


def validate_combo_print_texts(
    components: Sequence[ComponentSpec],
    raw_combo_texts: dict[str, str] | None,
    raw_single_text: str | None = None,
) -> dict[str, str] | None:
    """Validate per-component print texts for a combo product."""
    required = [c for c in components if c.requires_print_text]
    if not required:
        return None
    if raw_combo_texts is not None and not isinstance(raw_combo_texts, dict):
        raise HTTPException(
            422,
            detail="Dữ liệu nội dung cần in không hợp lệ.",
        )

    counts: dict[str, int] = {}
    for c in required:
        counts[c.product_name] = counts.get(c.product_name, 0) + 1
    duplicate_names = {name for name, count in counts.items() if count > 1}

    raw_map = dict(raw_combo_texts or {})
    multiple = len(required) > 1
    validated: dict[str, str] = {}
    for c in required:
        key = str(c.component_id)
        candidate = raw_map.get(key)
        if candidate is None and not multiple and raw_single_text is not None:
            candidate = raw_single_text
        label = _component_display_label(c, duplicate_names) if multiple else None
        cleaned = validate_product_print_text(
            candidate,
            requires_print_text=True,
            max_length=c.print_text_max_length,
            component_name=label,
        )
        assert cleaned is not None
        validated[key] = cleaned
    return dict(sorted(validated.items()))


def _field(obj: Any, name: str, default: Any = None) -> Any:
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)


def compute_combo_available_qty(components: Sequence[ComponentSpec | dict[str, Any]]) -> int:
    """Available qty = min over components floor(component_available / qty); 0 if empty/inactive/OOS."""
    if not components:
        return 0
    capacities: list[int] = []
    for comp in components:
        variant_active = bool(_field(comp, "variant_is_active", True))
        product_active = bool(_field(comp, "product_is_active", True))
        qty = int(_field(comp, "qty", 0))
        avail = int(_field(comp, "available_qty", 0))
        if not variant_active or not product_active or qty <= 0 or avail <= 0:
            return 0
        cap = avail // qty
        if cap <= 0:
            return 0
        capacities.append(cap)
    return min(capacities) if capacities else 0


def compute_combo_unit_weight_grams(components: Sequence[ComponentSpec | dict[str, Any]]) -> int:
    """Unit weight of one combo = sum of component weight_grams * component qty."""
    return sum(max(0, int(_field(c, "weight_grams", 0))) * max(0, int(_field(c, "qty", 0))) for c in components)


def expand_checkout_line(
    *,
    product_id: UUID,
    variant_id: UUID,
    product_name: str,
    variant_title: str,
    sku: str,
    unit_price: int,
    weight_grams: int,
    qty: int,
    discount_amount: int,
    is_combo: bool = False,
    print_text: str | None = None,
    combo_print_texts: dict[str, str] | None = None,
    components: Sequence[ComponentSpec] = (),
) -> dict[str, Any]:
    """Build parent + child order-item specs without double-counting price or shipping weight."""
    if not is_combo:
        return {
            "is_combo": False,
            "product_id": product_id,
            "variant_id": variant_id,
            "product_name_snapshot": product_name,
            "variant_title_snapshot": variant_title,
            "sku_snapshot": sku,
            "weight_grams_snapshot": int(weight_grams),
            "qty": int(qty),
            "unit_price": int(unit_price),
            "line_total": int(unit_price) * int(qty),
            "discount_amount": int(discount_amount),
            "print_text": print_text,
            "children": [],
        }

    combo_unit_weight = compute_combo_unit_weight_grams(components)
    children: list[dict[str, Any]] = []
    texts = combo_print_texts or {}
    for comp in components:
        children.append(
            {
                "is_combo": False,
                "product_id": comp.product_id,
                "variant_id": comp.variant_id,
                "product_name_snapshot": comp.product_name,
                "variant_title_snapshot": comp.variant_title,
                "sku_snapshot": comp.sku,
                "weight_grams_snapshot": 0,
                "qty": int(comp.qty) * int(qty),
                "unit_price": 0,
                "line_total": 0,
                "discount_amount": 0,
                "print_text": texts.get(str(comp.component_id)),
            }
        )
    return {
        "is_combo": True,
        "product_id": product_id,
        "variant_id": variant_id,
        "product_name_snapshot": product_name,
        "variant_title_snapshot": variant_title,
        "sku_snapshot": sku,
        "weight_grams_snapshot": combo_unit_weight,
        "qty": int(qty),
        "unit_price": int(unit_price),
        "line_total": int(unit_price) * int(qty),
        "discount_amount": int(discount_amount),
        "print_text": None,
        "children": children,
    }


async def load_combo_specs_map(
    session: AsyncSession,
    combo_product_ids: Iterable[UUID],
) -> dict[UUID, list[ComponentSpec]]:
    ids = list(dict.fromkeys(combo_product_ids))
    if not ids:
        return {}
    rows = (
        await session.execute(
            select(ComboComponent, ProductVariant, Product)
            .join(ProductVariant, ProductVariant.id == ComboComponent.component_variant_id)
            .join(Product, Product.id == ProductVariant.product_id)
            .where(ComboComponent.combo_product_id.in_(ids))
            .order_by(ComboComponent.sort_order, ComboComponent.id)
        )
    ).all()
    if not rows:
        return {pid: [] for pid in ids}

    comp_product_ids = {prod.id for _cc, _pv, prod in rows}
    img_rows = (
        await session.scalars(
            select(ProductImage)
            .where(ProductImage.product_id.in_(comp_product_ids))
            .order_by(ProductImage.sort_order, ProductImage.created_at)
        )
    ).all()

    result: dict[UUID, list[ComponentSpec]] = {pid: [] for pid in ids}
    for cc, pv, prod in rows:
        img = next((i for i in img_rows if i.product_id == prod.id and i.variant_id == pv.id), None)
        if img is None:
            img = next((i for i in img_rows if i.product_id == prod.id and i.variant_id is None), None)
        if img is None:
            img = next((i for i in img_rows if i.product_id == prod.id), None)
        result.setdefault(cc.combo_product_id, []).append(
            ComponentSpec(
                component_id=cc.id,
                product_id=prod.id,
                variant_id=pv.id,
                product_name=prod.name,
                product_slug=prod.slug,
                variant_title=pv.title,
                sku=pv.sku,
                qty=cc.qty,
                unit_price=pv.price,
                weight_grams=pv.weight_grams,
                available_qty=pv.cached_available_qty,
                variant_is_active=bool(pv.is_active),
                product_is_active=(prod.status == "active"),
                requires_print_text=bool(prod.requires_print_text),
                print_text_max_length=int(prod.print_text_max_length or 30),
                image=img.r2_url if img else None,
                sort_order=cc.sort_order,
            )
        )
    return result
