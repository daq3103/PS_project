"""Normalize legacy ProductVariant.options["unit"] values (e.g. "cái" on food/litter/collars).

Dry-run by default (prints proposed changes without writing to DB).
Pass --apply to persist updates.

Usage (inside api container or with DATABASE_URL):
  python scripts/normalize_variant_units.py
  python scripts/normalize_variant_units.py --apply
"""

from __future__ import annotations

import argparse
import asyncio
import re
import sys
import unicodedata
from pathlib import Path

_SCRIPT = Path(__file__).resolve().parent
if (_SCRIPT.parent / "app").is_dir():
    BACKEND = _SCRIPT.parent
elif (_SCRIPT.parent / "backend" / "app").is_dir():
    BACKEND = _SCRIPT.parent / "backend"
else:
    raise SystemExit("Cannot locate backend/app")
if str(BACKEND) not in sys.path:
    sys.path.insert(0, str(BACKEND))

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.core.database import AsyncSessionLocal
from app.models.catalog import Category, Product, ProductVariant


def strip_accents(text: str) -> str:
    lowered = text.lower()
    normalized = unicodedata.normalize("NFD", lowered)
    without_marks = "".join(ch for ch in normalized if unicodedata.category(ch) != "Mn")
    cleaned = without_marks.replace("đ", "d")
    cleaned = re.sub(r"[-_/]+", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def has_word(haystack: str, words: list[str]) -> bool:
    return any(re.search(rf"(^|\s){re.escape(w)}(\s|$)", haystack) for w in words)


def contains_any(haystack: str, phrases: list[str]) -> bool:
    return any(p in haystack for p in phrases)


def is_weight_or_volume(text: str) -> bool:
    return bool(re.search(r"\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|gam|l|lit|lít|ml)\b", text, re.I))


def suggest_unit(category: Category | None, product: Product, variant: ProductVariant) -> str | None:
    if getattr(product, "is_combo", False):
        return None

    raw_unit = str((variant.options or {}).get("unit") or "").strip()
    unit_norm = strip_accents(raw_unit)
    # Only fix missing units or legacy default "cái"
    if unit_norm and unit_norm != "cai":
        return None

    cat_name = category.name if category else ""
    cat_slug = category.slug if category else ""
    raw_combined = f"{cat_name} {cat_slug} {product.name} {product.slug}".lower()
    cat_norm = strip_accents(f"{cat_name} {cat_slug}")
    prod_norm = strip_accents(f"{product.name} {product.slug}")
    combined = f"{cat_norm} {prod_norm}".strip()
    title_norm = strip_accents(variant.title or "")

    # Explicit unit hints inside variant title
    for key, unit in [
        ("lon", "lon"),
        ("hop", "hộp"),
        ("chai", "chai"),
        ("tuyp", "tuýp"),
        ("loc", "lốc"),
        ("thung", "thùng"),
        ("bao", "bao"),
        ("goi", "gói"),
        ("tui", "túi"),
    ]:
        if has_word(title_norm, [key]):
            return unit

    # Litter (avoid false match on English "cat")
    if re.search(r"\bcát\b", raw_combined) or contains_any(
        combined,
        [
            "cat ve sinh",
            "cat meo",
            "cat dau nanh",
            "cat dat set",
            "cat bentonite",
            "cat go",
            "cat thuy tinh",
            "cat khong mui",
            "litter",
            "ta lot",
            "bim cho",
            "bim meo",
        ],
    ):
        if contains_any(prod_norm, ["khay ve sinh", "nha ve sinh", "xeng"]):
            return "chiếc"
        if contains_any(combined, ["dat set", "bentonite", "bao"]):
            return "bao"
        return "túi"

    # Wet food / pate
    if contains_any(
        combined,
        ["pate", "pa te", "sup thuong", "thuc an uot", "do an uot", "do uot", "sua bot", "sua cho", "sua meo"],
    ):
        if has_word(combined, ["lon"]):
            return "lon"
        if has_word(combined, ["hop"]):
            return "hộp"
        if has_word(combined, ["chai"]):
            return "chai"
        return "gói"

    # Care & health
    if contains_any(
        combined,
        ["sua tam", "dau goi", "xit khu mui", "khu mui", "nho gay", "tay giun", "ve ran", "thuoc", "vitamin", "gel dinh duong"],
    ):
        if contains_any(combined, ["nho gay", "ong"]):
            return "ống"
        if contains_any(combined, ["gel", "tuyp"]):
            return "tuýp"
        if contains_any(combined, ["vien", "hop"]):
            return "hộp"
        return "chai"

    # Dry food / kibble / snacks
    if re.search(r"\bhạt\b", raw_combined) or contains_any(
        combined,
        ["thuc an", "do an", "hat kho", "hat cho", "hat meo", "banh thuong", "snack", "xuong gam", "kibble", "food"],
    ) or has_word(combined, ["hat"]):
        if contains_any(combined, ["banh thuong", "snack", "xuong gam"]):
            return "gói"
        return "túi"

    # Collars, accessories, trackers (upgrade legacy "cái" -> "chiếc" / "bộ")
    if contains_any(
        combined,
        ["vong co", "day dat", "the ten", "bang ten", "quan ao", "collar", "leash", "harness", "dinh vi", "gps", "airtag", "tracker"],
    ):
        if has_word(combined, ["bo", "set"]):
            return "bộ"
        return "chiếc"

    # Any other product whose variant title is clearly weight/volume
    if is_weight_or_volume(variant.title or ""):
        if re.search(r"\b\d+(?:[.,]\d+)?\s*ml\b", variant.title or "", re.I):
            return "chai"
        return "túi"

    return None


async def run(apply: bool) -> None:
    async with AsyncSessionLocal() as session:
        categories = {
            c.id: c
            for c in (await session.scalars(select(Category))).all()
        }
        products = (
            await session.scalars(
                select(Product).options(selectinload(Product.variants))
            )
        ).all()

        changes: list[tuple[Product, ProductVariant, str, str]] = []
        for product in products:
            category = categories.get(product.category_id)
            for variant in product.variants:
                suggested = suggest_unit(category, product, variant)
                current = str((variant.options or {}).get("unit") or "(trống)")
                if suggested and suggested != current:
                    changes.append((product, variant, current, suggested))
                    if apply:
                        variant.options = {**(variant.options or {}), "unit": suggested}

        if not changes:
            print("Không có biến thể nào cần chuẩn hoá đơn vị.")
            return

        mode = "APPLY" if apply else "DRY-RUN"
        print(f"[{mode}] Tìm thấy {len(changes)} biến thể cần cập nhật:")
        for product, variant, old_unit, new_unit in changes:
            print(f"  - {product.name} | {variant.sku} ({variant.title}): {old_unit} -> {new_unit}")

        if apply:
            await session.commit()
            print(f"Đã cập nhật xong {len(changes)} biến thể.")
        else:
            print("Chưa ghi vào DB. Chạy lại với --apply để áp dụng.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Chuẩn hoá đơn vị biến thể sản phẩm.")
    parser.add_argument("--apply", action="store_true", help="Ghi thay đổi vào database.")
    args = parser.parse_args()
    asyncio.run(run(apply=args.apply))


if __name__ == "__main__":
    main()
