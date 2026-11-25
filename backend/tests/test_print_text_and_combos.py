"""DB-free unit tests for print-text validation, combo availability, order expansion, and FEFO filtering."""

from __future__ import annotations

import importlib.util
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.modules.cart.service import cart_line_key
from app.modules.catalog.combo_router import ComboComponentIn, validate_combo_rules
from app.modules.catalog.combo_utils import (
    ComponentSpec,
    compute_combo_available_qty,
    compute_combo_unit_weight_grams,
    expand_checkout_line,
    sanitize_print_text,
    validate_combo_print_texts,
    validate_product_print_text,
)
from app.modules.catalog.schemas import ProductCreate, ProductUpdate
from app.modules.inventory.fefo_service import select_inventory_items
from app.modules.order.schemas import sort_order_items_out


def _make_spec(
    *,
    name: str = "Thẻ tên inox",
    variant_title: str = "Mặc định",
    qty: int = 1,
    unit_price: int = 50000,
    weight_grams: int = 50,
    available_qty: int = 10,
    variant_is_active: bool = True,
    product_is_active: bool = True,
    requires_print_text: bool = False,
    print_text_max_length: int = 30,
) -> ComponentSpec:
    return ComponentSpec(
        component_id=uuid4(),
        product_id=uuid4(),
        variant_id=uuid4(),
        product_name=name,
        product_slug="san-pham",
        variant_title=variant_title,
        sku=f"SKU-{uuid4().hex[:6]}",
        qty=qty,
        unit_price=unit_price,
        weight_grams=weight_grams,
        available_qty=available_qty,
        variant_is_active=variant_is_active,
        product_is_active=product_is_active,
        requires_print_text=requires_print_text,
        print_text_max_length=print_text_max_length,
    )


def test_print_text_sanitizer_strips_control_chars_and_collapses_whitespace():
    assert sanitize_print_text(None) == ""
    assert sanitize_print_text("   \x00\x07\x1b   ") == ""
    assert sanitize_print_text("  Mư\x00ớp\x1f  -\t\n 0912345678  ") == "Mướp - 0912345678"
    assert sanitize_print_text("Bơ\u200b   0988111222\ufeff") == "Bơ 0988111222"


def test_print_text_validator_required_max_length_and_ignored_for_non_flag():
    # Ignored when product does not require print text
    assert (
        validate_product_print_text("Mướp - 0912", requires_print_text=False, max_length=10)
        is None
    )
    assert validate_product_print_text(None, requires_print_text=False) is None

    # Required when flag is True
    with pytest.raises(HTTPException) as exc_empty:
        validate_product_print_text("  \x00\t  ", requires_print_text=True, max_length=30)
    assert exc_empty.value.status_code == 422
    assert "Vui lòng nhập nội dung cần in" in exc_empty.value.detail

    # Valid Vietnamese text within max_length
    cleaned = validate_product_print_text(
        "  Mướp   -   0912345678 ", requires_print_text=True, max_length=25
    )
    assert cleaned == "Mướp - 0912345678"

    # Rejects exceeding max_length after sanitization
    with pytest.raises(HTTPException) as exc_long:
        validate_product_print_text("Mướp - 0912345678", requires_print_text=True, max_length=10)
    assert exc_long.value.status_code == 422
    assert "tối đa 10 ký tự" in exc_long.value.detail


def test_combo_print_texts_validation_single_and_multiple_components():
    normal_comp = _make_spec(name="Vòng cổ vải", requires_print_text=False)
    tag_comp_1 = _make_spec(name="Thẻ tên tròn", qty=2, requires_print_text=True, print_text_max_length=20)
    tag_comp_2 = _make_spec(name="Thẻ tên xương", qty=1, requires_print_text=True, print_text_max_length=15)

    # Combo without print-text components ignores any input
    assert validate_combo_print_texts([normal_comp], {str(normal_comp.component_id): "ABC"}) is None

    # Single print-text component (even qty=2) requires one text and ignores non-print components
    res_single = validate_combo_print_texts(
        [normal_comp, tag_comp_1],
        {
            str(normal_comp.component_id): "Ignored",
            str(tag_comp_1.component_id): "  Mướp - 0912  ",
        },
    )
    assert res_single == {str(tag_comp_1.component_id): "Mướp - 0912"}

    # Multiple distinct print-text components require each and name the missing component
    with pytest.raises(HTTPException) as exc_missing_second:
        validate_combo_print_texts(
            [tag_comp_1, tag_comp_2],
            {str(tag_comp_1.component_id): "Mướp"},
        )
    assert exc_missing_second.value.status_code == 422
    assert "Thẻ tên xương" in exc_missing_second.value.detail


def test_product_schema_print_text_max_length_bounds():
    cat_id = uuid4()
    valid = ProductCreate(
        category_id=cat_id,
        name="Thẻ tên",
        slug="the-ten",
        pet_type="both",
        requires_print_text=True,
        print_text_max_length=40,
    )
    assert valid.requires_print_text is True
    assert valid.print_text_max_length == 40

    with pytest.raises(ValidationError):
        ProductUpdate(print_text_max_length=0)
    with pytest.raises(ValidationError):
        ProductUpdate(print_text_max_length=101)


def test_cart_line_key_separates_different_print_texts():
    vid = uuid4()
    assert cart_line_key(vid, "Mướp", None) != cart_line_key(vid, "Bơ", None)
    assert cart_line_key(vid, "Mướp", None) == cart_line_key(str(vid), "Mướp", None)
    assert cart_line_key(vid, None, {"b": "2", "a": "1"}) == cart_line_key(
        vid, None, {"a": "1", "b": "2"}
    )
    assert cart_line_key(vid, None, {"a": "Mướp"}) != cart_line_key(vid, None, {"a": "Bơ"})


def test_combo_availability_computation():
    assert compute_combo_available_qty([]) == 0

    # min(floor(10 / 3), floor(7 / 2)) = min(3, 3) = 3; with third floor(5 / 2) = 2 -> 2
    c1 = _make_spec(available_qty=10, qty=3)
    c2 = _make_spec(available_qty=5, qty=2)
    assert compute_combo_available_qty([c1, c2]) == 2

    # Insufficient stock for one component (< qty) -> 0
    c_low = _make_spec(available_qty=1, qty=2)
    assert compute_combo_available_qty([c1, c_low]) == 0

    # Inactive variant or inactive product -> 0
    c_inactive_var = _make_spec(available_qty=20, qty=1, variant_is_active=False)
    c_inactive_prod = _make_spec(available_qty=20, qty=1, product_is_active=False)
    assert compute_combo_available_qty([c1, c_inactive_var]) == 0
    assert compute_combo_available_qty([c1, c_inactive_prod]) == 0


def test_order_line_expansion_qty_prices_and_shipping_weight():
    comp_a = _make_spec(
        name="Vòng cổ",
        qty=2,
        unit_price=60000,
        weight_grams=120,
        requires_print_text=False,
    )
    comp_b = _make_spec(
        name="Thẻ tên",
        qty=1,
        unit_price=50000,
        weight_grams=30,
        requires_print_text=True,
    )
    combo_pid = uuid4()
    combo_vid = uuid4()
    combo_qty = 3

    expanded = expand_checkout_line(
        product_id=combo_pid,
        variant_id=combo_vid,
        product_name="Combo Đi Dạo",
        variant_title="Combo",
        sku="COMBO-01",
        unit_price=140000,
        weight_grams=270,
        qty=combo_qty,
        discount_amount=20000,
        is_combo=True,
        combo_print_texts={str(comp_b.component_id): "Mướp - 0912345678"},
        components=[comp_a, comp_b],
    )

    # Parent holds revenue, discount, and unit weight; print_text is None on parent
    expected_unit_weight = 120 * 2 + 30 * 1
    assert compute_combo_unit_weight_grams([comp_a, comp_b]) == expected_unit_weight
    assert expanded["is_combo"] is True
    assert expanded["qty"] == 3
    assert expanded["unit_price"] == 140000
    assert expanded["line_total"] == 420000
    assert expanded["discount_amount"] == 20000
    assert expanded["weight_grams_snapshot"] == expected_unit_weight
    assert expanded["print_text"] is None

    # Children have qty = comp.qty * combo_qty, 0đ price, 0g weight, and mapped print_text
    children = expanded["children"]
    assert len(children) == 2
    assert children[0]["qty"] == 2 * 3
    assert children[0]["unit_price"] == 0
    assert children[0]["line_total"] == 0
    assert children[0]["weight_grams_snapshot"] == 0
    assert children[0]["print_text"] is None

    assert children[1]["qty"] == 1 * 3
    assert children[1]["unit_price"] == 0
    assert children[1]["line_total"] == 0
    assert children[1]["weight_grams_snapshot"] == 0
    assert children[1]["print_text"] == "Mướp - 0912345678"

    # Total order weight across parent + children equals expected_unit_weight * combo_qty (not double-counted)
    all_rows = [expanded, *children]
    total_order_weight = sum(r["weight_grams_snapshot"] * r["qty"] for r in all_rows)
    assert total_order_weight == expected_unit_weight * combo_qty

    # Total revenue across parent + children equals parent line_total only
    assert sum(r["line_total"] for r in all_rows) == 420000


def test_inventory_selection_helper_skips_combo_parent_lines():
    parent_id = uuid4()
    child_1_id = uuid4()
    child_2_id = uuid4()
    normal_id = uuid4()

    # Case 1: Dict items identified by is_combo flag
    fefo_dicts = [
        {"order_item_id": parent_id, "variant_id": uuid4(), "qty": 2, "is_combo": True},
        {"order_item_id": child_1_id, "variant_id": uuid4(), "qty": 4, "is_combo": False, "parent_item_id": parent_id},
        {"order_item_id": child_2_id, "variant_id": uuid4(), "qty": 2, "is_combo": False, "parent_item_id": parent_id},
        {"order_item_id": normal_id, "variant_id": uuid4(), "qty": 1, "is_combo": False},
    ]
    selected_dicts = select_inventory_items(fefo_dicts)
    assert [d["order_item_id"] for d in selected_dicts] == [child_1_id, child_2_id, normal_id]

    # Case 2: ORM-like objects identified solely by having children referencing parent_item_id
    orm_rows = [
        SimpleNamespace(id=parent_id, variant_id=uuid4(), qty=2, parent_item_id=None),
        SimpleNamespace(id=child_1_id, variant_id=uuid4(), qty=4, parent_item_id=parent_id),
        SimpleNamespace(id=normal_id, variant_id=uuid4(), qty=1, parent_item_id=None),
    ]
    selected_orm = select_inventory_items(orm_rows)
    assert [r.id for r in selected_orm] == [child_1_id, normal_id]


def test_admin_combo_validation_rules():
    v1, v2 = uuid4(), uuid4()

    # Valid: 2 distinct components with qty=1
    validate_combo_rules(
        [ComboComponentIn(component_variant_id=v1, qty=1), ComboComponentIn(component_variant_id=v2, qty=1)],
        price=100000,
        compare_at_price=120000,
    )
    # Valid: 1 component with qty >= 2
    validate_combo_rules(
        [ComboComponentIn(component_variant_id=v1, qty=2)],
        price=90000,
        compare_at_price=None,
    )

    # Invalid: 1 component with qty == 1
    with pytest.raises(HTTPException) as exc_single:
        validate_combo_rules([ComboComponentIn(component_variant_id=v1, qty=1)], price=50000, compare_at_price=None)
    assert exc_single.value.status_code == 422

    # Invalid: duplicate variant lines
    with pytest.raises(HTTPException) as exc_dup:
        validate_combo_rules(
            [ComboComponentIn(component_variant_id=v1, qty=1), ComboComponentIn(component_variant_id=v1, qty=1)],
            price=80000,
            compare_at_price=None,
        )
    assert exc_dup.value.status_code == 422

    # Invalid: price <= 0 or compare_at_price < price
    with pytest.raises(HTTPException):
        validate_combo_rules([ComboComponentIn(component_variant_id=v1, qty=2)], price=0, compare_at_price=None)
    with pytest.raises(HTTPException):
        validate_combo_rules([ComboComponentIn(component_variant_id=v1, qty=2)], price=100000, compare_at_price=90000)


def test_sort_order_items_groups_children_under_parent():
    parent_id = uuid4()
    normal_id = uuid4()
    child_id = uuid4()
    raw = [
        SimpleNamespace(
            id=child_id,
            variant_id=uuid4(),
            parent_item_id=parent_id,
            print_text="Mướp",
            product_name_snapshot="Thẻ tên",
            variant_title_snapshot="Mặc định",
            sku_snapshot="TAG-1",
            qty=1,
            unit_price=0,
            line_total=0,
            discount_amount=0,
        ),
        SimpleNamespace(
            id=parent_id,
            variant_id=uuid4(),
            parent_item_id=None,
            print_text=None,
            product_name_snapshot="Combo Thẻ",
            variant_title_snapshot="Combo",
            sku_snapshot="COMBO-1",
            qty=1,
            unit_price=99000,
            line_total=99000,
            discount_amount=0,
        ),
        SimpleNamespace(
            id=normal_id,
            variant_id=uuid4(),
            parent_item_id=None,
            print_text=None,
            product_name_snapshot="Hạt mèo",
            variant_title_snapshot="1kg",
            sku_snapshot="FOOD-1",
            qty=1,
            unit_price=120000,
            line_total=120000,
            discount_amount=0,
        ),
    ]
    ordered = sort_order_items_out(raw)  # type: ignore[arg-type]
    assert [i.id for i in ordered] == [parent_id, child_id, normal_id]
    assert ordered[1].print_text == "Mướp"
    assert ordered[1].parent_item_id == parent_id


def test_migration_0029_imports_cleanly_and_chains_from_0028():
    mig_path = (
        Path(__file__).resolve().parent.parent
        / "alembic"
        / "versions"
        / "0029_print_text_and_combos.py"
    )
    spec = importlib.util.spec_from_file_location("mig_0029", mig_path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    assert mod.revision == "0029_print_text_and_combos"
    assert mod.down_revision == "0028_payos_transaction_logs"
    assert callable(mod.upgrade)
    assert callable(mod.downgrade)
    _ = datetime.now(UTC)
