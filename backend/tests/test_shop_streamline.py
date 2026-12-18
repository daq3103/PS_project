"""Unit tests for 3-rhythm Shop Admin streamlining (no live database required)."""

from __future__ import annotations

from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.models.inventory import WarehouseSku
from app.modules.admin import operations_router
from app.modules.admin.router import ManualShipmentIn
from app.modules.catalog import service as catalog_service
from app.modules.catalog import shipping_settings
from app.modules.catalog.schemas import ProductCreate, VariantCreate
from app.modules.inventory import sku_service
from app.modules.order import checkout as checkout_module


@pytest.mark.asyncio
async def test_ensure_variant_warehouse_sku_creates_and_links_new_sku(monkeypatch):
    added: list[object] = []
    linked: list[tuple[object, object]] = []

    async def fake_link(session, variant, sku):
        variant.warehouse_sku_id = sku.id
        linked.append((variant, sku))

    monkeypatch.setattr(sku_service, "link_variant_sku", fake_link)
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=None),
        add=added.append,
        flush=AsyncMock(),
    )
    product = SimpleNamespace(id=uuid4(), name="Hạt mèo Royal Canin", is_combo=False)
    variant = SimpleNamespace(
        id=uuid4(),
        sku="rc-fit-2kg",
        title="Túi 2kg",
        options={"unit": "túi"},
        warehouse_sku_id=None,
    )

    sku = await sku_service.ensure_variant_warehouse_sku(session, product, variant)

    assert isinstance(sku, WarehouseSku)
    assert sku.sku == "RC-FIT-2KG"
    assert sku.name == "Hạt mèo Royal Canin — Túi 2kg"
    assert sku.unit == "túi"
    assert added == [sku]
    assert len(linked) == 1


@pytest.mark.asyncio
async def test_ensure_variant_warehouse_sku_reuses_unlinked_sku(monkeypatch):
    existing_sku = SimpleNamespace(id=uuid4(), sku="PATE-GA", name="Pate Gà", unit="lon")
    linked: list[object] = []

    async def fake_link(session, variant, sku):
        variant.warehouse_sku_id = sku.id
        linked.append(sku)

    monkeypatch.setattr(sku_service, "link_variant_sku", fake_link)
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[existing_sku, None]),
        add=AsyncMock(),
        flush=AsyncMock(),
    )
    product = SimpleNamespace(id=uuid4(), name="Pate Gà", is_combo=False)
    variant = SimpleNamespace(
        id=uuid4(),
        sku="pate-ga",
        title="Mặc định",
        options={"unit": "lon"},
        warehouse_sku_id=None,
    )

    sku = await sku_service.ensure_variant_warehouse_sku(session, product, variant)

    assert sku is existing_sku
    assert linked == [existing_sku]
    session.add.assert_not_called()


@pytest.mark.asyncio
async def test_ensure_variant_warehouse_sku_avoids_collision_when_sku_taken(monkeypatch):
    existing_sku = SimpleNamespace(id=uuid4(), sku="COLLAR-M", name="Vòng cổ M", unit="cái")
    other_variant_id = uuid4()
    added: list[WarehouseSku] = []

    async def fake_link(session, variant, sku):
        variant.warehouse_sku_id = sku.id

    monkeypatch.setattr(sku_service, "link_variant_sku", fake_link)
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[existing_sku, other_variant_id]),
        add=added.append,
        flush=AsyncMock(),
    )
    product = SimpleNamespace(id=uuid4(), name="Vòng cổ da", is_combo=False)
    variant = SimpleNamespace(
        id=uuid4(),
        sku="collar-m",
        title="Mặc định",
        options={},
        warehouse_sku_id=None,
    )

    sku = await sku_service.ensure_variant_warehouse_sku(session, product, variant)

    assert len(added) == 1
    assert sku.sku == f"COLLAR-M-{variant.id.hex[:6].upper()}"
    assert sku.name == "Vòng cổ da"
    assert sku.unit == "cái"


@pytest.mark.asyncio
async def test_catalog_auto_links_regular_variants_and_skips_combos(monkeypatch):
    ensured: list[str] = []
    explicit_linked: list[str] = []

    async def fake_ensure(session, product, variant):
        ensured.append(variant.sku)

    async def fake_get_sku(session, sku_id):
        return SimpleNamespace(id=sku_id, sku="EXPLICIT")

    async def fake_link(session, variant, sku):
        explicit_linked.append(variant.sku)

    monkeypatch.setattr(catalog_service, "ensure_variant_warehouse_sku", fake_ensure)
    monkeypatch.setattr(catalog_service, "get_sku_or_404", fake_get_sku)
    monkeypatch.setattr(catalog_service, "link_variant_sku", fake_link)
    monkeypatch.setattr(
        catalog_service,
        "get_product",
        AsyncMock(side_effect=lambda _s, pid: SimpleNamespace(id=pid, is_combo=False, variants=[])),
    )

    session = SimpleNamespace(
        scalar=AsyncMock(return_value=None),
        get=AsyncMock(return_value=SimpleNamespace(id=uuid4())),
        add=lambda _obj: None,
        flush=AsyncMock(),
    )
    cat_id = uuid4()
    explicit_sku_id = uuid4()
    data = ProductCreate(
        category_id=cat_id,
        name="Cát vệ sinh",
        slug="cat-ve-sinh",
        pet_type="cat",
        variants=[
            VariantCreate(sku="CAT-5L", title="Túi 5L", price=90000, weight_grams=4000),
            VariantCreate(
                sku="CAT-10L",
                title="Túi 10L",
                price=170000,
                weight_grams=8000,
                warehouse_sku_id=explicit_sku_id,
            ),
        ],
    )
    await catalog_service.create_product(session, data)
    assert ensured == ["CAT-5L"]
    assert explicit_linked == ["CAT-10L"]

    ensured.clear()
    monkeypatch.setattr(
        catalog_service,
        "get_product",
        AsyncMock(return_value=SimpleNamespace(id=uuid4(), is_combo=True, variants=[])),
    )
    await catalog_service.create_variant(
        session,
        uuid4(),
        VariantCreate(sku="COMBO-1", title="Combo", price=250000, weight_grams=5000),
    )
    assert ensured == []


@pytest.mark.asyncio
async def test_operations_returns_jobs_and_cases_and_resolves_without_mandatory_reference():
    now = datetime.now(UTC)
    case_id = uuid4()
    order_id = uuid4()
    case_obj = SimpleNamespace(
        id=case_id,
        order_id=order_id,
        kind="refund_required",
        amount=120000,
        status="open",
        created_at=now,
        resolved_by=None,
        resolved_at=None,
        resolution_reference=None,
        note=None,
    )

    session = SimpleNamespace(
        scalars=AsyncMock(return_value=SimpleNamespace(all=lambda: [])),
        execute=AsyncMock(return_value=SimpleNamespace(all=lambda: [(case_obj, "PH123456")])),
        get=AsyncMock(return_value=case_obj),
        scalar=AsyncMock(return_value=case_obj),
    )

    result = await operations_router.operations(db=session)
    assert result["jobs"] == []
    assert len(result["cases"]) == 1
    assert result["cases"][0]["order_code"] == "PH123456"
    assert "cod_unpaid" not in result

    staff = SimpleNamespace(id=uuid4())
    resolved = await operations_router.resolve_case(
        case_id=case_id,
        body=operations_router.ResolveIn(),
        owner=staff,
        db=session,
    )
    assert resolved == {"status": "resolved"}
    assert case_obj.status == "resolved"
    assert case_obj.resolution_reference is None


@pytest.mark.asyncio
async def test_ship_from_confirmed_and_complete_auto_settles_cod(monkeypatch):
    from app.modules.admin import router as admin_router

    deducted: list[object] = []
    transitions: list[tuple[str, str]] = []

    async def fake_transition(session, oid, from_status, to_status, actor_type, actor_user_id=None, note=None):
        transitions.append((from_status, to_status))
        order_obj.status = to_status

    async def fake_deduct(session, oid):
        deducted.append(oid)

    monkeypatch.setattr(admin_router, "transition_order", fake_transition)
    monkeypatch.setattr(admin_router, "deduct_on_pack", fake_deduct)
    monkeypatch.setattr(
        admin_router.OrderOut,
        "from_order",
        classmethod(lambda cls, o, items: SimpleNamespace(status=o.status, payment_status=o.payment_status)),
    )

    oid = uuid4()
    order_obj = SimpleNamespace(
        id=oid,
        status="confirmed",
        payment_method="cod",
        payment_status="unpaid",
        total_amount=95000,
    )
    added: list[object] = []
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[order_obj, None, None, order_obj, None, None]),
        scalars=AsyncMock(return_value=SimpleNamespace(all=lambda: [])),
        add=added.append,
        refresh=AsyncMock(),
        commit=AsyncMock(),
    )
    staff = SimpleNamespace(id=uuid4())

    shipped = await admin_router.ship_order(
        order_id=oid,
        body=admin_router.ShipOrderIn(carrier_code="ghn", tracking_code="GHN888"),
        staff=staff,
        session=session,
    )
    assert shipped.status == "shipped"
    assert deducted == [oid]
    assert transitions == [("confirmed", "shipped")]

    completed = await admin_router.confirm_manual_delivery(
        order_id=oid,
        body=admin_router.ManualDeliveryIn(),
        staff=staff,
        session=session,
    )
    assert completed.status == "delivered"
    assert completed.payment_status == "paid"
    assert transitions[-1] == ("shipped", "delivered")
    assert any(getattr(obj, "provider", None) == "manual_cod" for obj in added)


def test_variant_and_shipment_schemas_default_weight_to_500():
    variant = VariantCreate(sku="CAT-LITTER", title="Cát 10kg", price=120000)
    shipment = ManualShipmentIn(carrier_code="ghn", tracking_code="GHN-123")
    assert variant.weight_grams == 500
    assert shipment.total_weight_grams == 500


@pytest.mark.asyncio
async def test_checkout_price_lines_uses_flat_shipping_fee_regardless_of_weight(monkeypatch):
    monkeypatch.setattr(shipping_settings, "shop_shipping_fees", AsyncMock(return_value=(25000, 7000)))
    monkeypatch.setattr(checkout_module, "regional_minimum", AsyncMock(return_value=None))

    lines = [
        SimpleNamespace(
            product=SimpleNamespace(is_combo=False),
            variant=SimpleNamespace(price=100000, weight_grams=10000),
            components=[],
            qty=2,
        )
    ]
    body = SimpleNamespace(
        promo_code=None,
        customer_phone="0901234567",
        shipping_address={"province": "Hà Nội"},
    )
    pricing, promo_id, coupon_snapshot = await checkout_module.price_lines(
        SimpleNamespace(), lines, body, None
    )

    assert pricing["subtotal_amount"] == 200000
    assert pricing["shipping_fee"] == 25000
    assert pricing["total_amount"] == 225000
    assert promo_id is None
    assert coupon_snapshot is None


@pytest.mark.asyncio
async def test_create_variant_and_link_sku_refresh_variant_before_validation(monkeypatch):
    monkeypatch.setattr(sku_service, "_refresh_variant_cache", AsyncMock())
    refreshed: list[object] = []

    async def fake_refresh(obj):
        refreshed.append(obj)

    session = SimpleNamespace(
        scalar=AsyncMock(return_value=None),
        execute=AsyncMock(),
        flush=AsyncMock(),
        refresh=AsyncMock(side_effect=fake_refresh),
    )
    variant = SimpleNamespace(id=uuid4(), warehouse_sku_id=None)
    sku = SimpleNamespace(id=uuid4(), sku="SKU-REFRESH")

    await sku_service.link_variant_sku(session, variant, sku)
    assert refreshed == [variant]

    refreshed.clear()
    monkeypatch.setattr(
        catalog_service,
        "get_product",
        AsyncMock(return_value=SimpleNamespace(id=uuid4(), is_combo=False, variants=[])),
    )
    monkeypatch.setattr(catalog_service, "ensure_variant_warehouse_sku", AsyncMock())
    create_session = SimpleNamespace(
        scalar=AsyncMock(return_value=None),
        add=lambda _obj: None,
        flush=AsyncMock(),
        refresh=AsyncMock(side_effect=fake_refresh),
    )
    created = await catalog_service.create_variant(
        create_session,
        uuid4(),
        VariantCreate(sku="SKU-NEW", title="Đỏ", price=50000),
    )
    assert refreshed == [created]


@pytest.mark.asyncio
async def test_delete_variant_blocks_last_visible_variant():
    from fastapi import HTTPException

    vid = uuid4()
    pid = uuid4()
    variant = SimpleNamespace(id=vid, product_id=pid, warehouse_sku_id=None, is_active=True)
    product = SimpleNamespace(id=pid, is_combo=False)
    session = SimpleNamespace(
        scalar=AsyncMock(side_effect=[variant, 1]),
        get=AsyncMock(side_effect=[None, product]),
    )
    with pytest.raises(HTTPException) as exc:
        await catalog_service.delete_variant(session, vid, uuid4())
    assert exc.value.status_code == 409


@pytest.mark.asyncio
async def test_delete_variant_hard_deletes_unreferenced_variant_and_empty_sku():
    vid = uuid4()
    pid = uuid4()
    sku_id = uuid4()
    variant = SimpleNamespace(id=vid, product_id=pid, warehouse_sku_id=sku_id, is_active=True)
    product = SimpleNamespace(id=pid, is_combo=False)
    deleted: list[object] = []

    async def fake_delete(obj):
        deleted.append(obj)

    session = SimpleNamespace(
        scalar=AsyncMock(
            side_effect=[
                variant,  # lock variant
                2,        # visible_count
                None,     # in_active_combo
                None,     # has_reserved
                None,     # has_orders
                None,     # has_any_combo
                None,     # has_variant_lots
                None,     # has_sku_lots
            ]
        ),
        get=AsyncMock(side_effect=[None, product, None]),
        execute=AsyncMock(),
        delete=AsyncMock(side_effect=fake_delete),
        flush=AsyncMock(),
    )
    res = await catalog_service.delete_variant(session, vid, uuid4())
    assert res == {"id": str(vid), "mode": "hard", "sku_deleted": True}
    assert deleted == [variant]
    assert session.execute.await_count == 2


@pytest.mark.asyncio
async def test_delete_variant_soft_archives_when_orders_or_lots_exist(monkeypatch):
    monkeypatch.setattr(catalog_service, "refresh_combos_for_component_variants", AsyncMock())
    vid = uuid4()
    pid = uuid4()
    actor = uuid4()
    variant = SimpleNamespace(id=vid, product_id=pid, warehouse_sku_id=uuid4(), is_active=True)
    product = SimpleNamespace(id=pid, is_combo=False)
    added: list[object] = []

    session = SimpleNamespace(
        scalar=AsyncMock(
            side_effect=[
                variant,  # lock variant
                2,        # visible_count
                None,     # in_active_combo
                None,     # has_reserved
                uuid4(),  # has_orders
                None,     # has_any_combo
                None,     # has_variant_lots
                None,     # has_sku_lots
            ]
        ),
        get=AsyncMock(side_effect=[None, product]),
        add=added.append,
        flush=AsyncMock(),
    )
    res = await catalog_service.delete_variant(session, vid, actor)
    assert res == {"id": str(vid), "mode": "soft", "sku_deleted": False}
    assert variant.is_active is False
    assert len(added) == 1 and added[0].resource_kind == "variants" and added[0].resource_id == vid
