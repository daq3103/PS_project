import os
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from app.core.database import get_db
from app.core.deps import require_shop_staff
from app.core.validation_errors import install_validation_handlers
from app.models.catalog import Category, Product, ProductVariant
from app.models.commerce import Promotion
from app.models.free_shipping import FreeShippingRule
from app.models.inventory import InventoryLot, WarehouseSku
from app.modules.catalog.free_shipping import (
    area_matches,
    build_free_zones,
    public_router,
    regional_minimum,
    router,
)
from app.modules.order.checkout import checkout, create_quote
from app.modules.order.schemas import CheckoutRequest

RULES_URL = "/api/v1/admin/shop/shipping/rules"


@pytest_asyncio.fixture
async def db():
    url = os.getenv("FREE_SHIPPING_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set FREE_SHIPPING_TEST_DATABASE_URL to a migrated temporary PostgreSQL database.")
    engine = create_async_engine(url, hide_parameters=True)
    try:
        async with engine.connect() as connection, connection.begin() as transaction:
            async with AsyncSession(
                bind=connection, expire_on_commit=False, join_transaction_mode="create_savepoint"
            ) as session:
                yield session
            await transaction.rollback()
    finally:
        await engine.dispose()


@pytest_asyncio.fixture
async def item(db):
    suffix = uuid4().hex
    category = Category(name="Danh mục mẫu", slug=f"test-category-{suffix}")
    product = Product(category=category, name="Sản phẩm mẫu", slug=f"test-product-{suffix}", pet_type="dog", status="active")
    variant = ProductVariant(product=product, sku=f"test-{suffix}", title="Mẫu", price=50_000, weight_grams=300)
    db.add(variant)
    await db.flush()
    wh_sku = WarehouseSku(id=variant.id, sku=variant.sku, name=variant.title)
    db.add(wh_sku)
    variant.warehouse_sku_id = wh_sku.id
    await db.flush()
    db.add(InventoryLot(sku_id=wh_sku.id, variant_id=variant.id, lot_no="Mẫu", unit_cost=10_000, qty_initial=10, qty_on_hand=10))
    await db.flush()
    return variant


def request(item, address, *, qty=1, promo=None):
    return CheckoutRequest(
        idempotency_key=uuid4().hex, customer_name="Người nhận", customer_phone="0901234567",
        shipping_address={"full_address": "12 Nguyễn Trãi, phường Thanh Xuân", **address},
        payment_method="cod", items=[{"variant_id": item.id, "qty": qty}], promo_code=promo,
    )


def rule(*, minimum=0, enabled=True, districts=()):
    return FreeShippingRule(enabled=enabled, minimum_subtotal=minimum, areas=[
        {"province_id": 1, "districts": list(districts)},
    ])


@pytest.mark.parametrize(
    "address,districts,enabled,free",
    [
        ({"province_id": 1}, (), True, True),
        ({"province_id": "1"}, (), True, True),
        ({"province_name": "  HA   NOI  "}, (), True, True),
        ({"province_id": 1, "district": "  dong   da "}, ("Quận Đống Đa",), True, True),
        ({"province": "Hà Nội", "district_name": "Đống Đa"}, ("Quận Đống Đa",), True, True),
        ({"province_id": 1, "district": "Ba Đình"}, ("Quận Đống Đa",), True, False),
        ({"province_id": 1, "full_address": "Số 1 Trần Duy Hưng, Cầu Giấy, Hà Nội"}, ("Cầu Giấy",), True, True),
        ({"province_id": 1, "full_address": "Số 1 Trần Duy Hưng, Cầu Giấy, Hà Nội"}, ("Quận Cầu Giấy",), True, True),
        ({"province_id": 1, "full_address": "Số 1 Láng, Đống Đa"}, ("Cầu Giấy",), True, False),
        ({"province_id": 1}, ("Quận Đống Đa",), True, False),
        ({"province_id": 2, "district": "Đống Đa"}, ("Quận Đống Đa",), True, False),
        ({"province_id": 999, "province": "Hà Nội"}, (), True, False),
        ({"full_address": "12 Nguyễn Trãi, Hà Nội"}, (), True, False),
        ({"province_id": 1}, (), False, False),
    ],
)
async def test_regional_match(db, item, address, districts, enabled, free):
    db.add(rule(enabled=enabled, districts=districts))
    await db.flush()
    quote = await create_quote(db, user_id=None, guest_token=uuid4().hex, body=request(item, address))
    assert quote["shipping_fee"] > 0
    assert quote["shipping_discount"] == (quote["shipping_fee"] if free else 0)
    assert quote.get("free_shipping_source") == ("region" if free else None)


async def test_threshold_uses_lowest_matching_rule_and_quote_matches_order(db, item):
    db.add_all([
        rule(minimum=120_000), rule(minimum=100_000, districts=("Đống Đa",)),
        rule(minimum=0, enabled=False),
    ])
    await db.flush()
    owner = uuid4().hex
    address = {"province_id": 1, "district": "Quận Đống Đa"}
    below = await create_quote(db, user_id=None, guest_token=owner, body=request(item, address))
    assert below["shipping_discount"] == 0
    assert below["shipping_fee"] > 0
    assert below["free_shipping_remaining"] == 50_000
    assert below["total_amount"] == 50_000 + below["shipping_fee"]

    body = request(item, address, qty=2)
    quote = await create_quote(db, user_id=None, guest_token=owner, body=body)
    assert quote["free_shipping_source"] == "region"
    assert "free_shipping_remaining" not in quote
    assert quote["total_amount"] == 100_000
    body = CheckoutRequest.model_validate({**body.model_dump(), "quote_id": quote["quote_id"]})
    await db.commit()
    db.expunge_all()
    order, _ = await checkout(db, user_id=None, guest_token=owner, body=body)
    for key in ("subtotal_amount", "discount_amount", "shipping_fee", "shipping_discount", "total_amount"):
        assert getattr(order, key) == quote[key]


@pytest.mark.parametrize(
    "discount_type,minimum,source,discount",
    [
        ("free_shipping", 0, "region", 0),
        ("free_shipping", 100_000, "promo", 0),
        ("percentage", 0, "region", 5_000),
        ("fixed_amount", 0, "region", 10),
    ],
)
async def test_promos_apply_without_stacking_shipping_discounts(db, item, discount_type, minimum, source, discount):
    now = datetime.now(UTC)
    db.add_all([rule(minimum=minimum), Promotion(
        code="REGIONALTEST", discount_type=discount_type, discount_value=10,
        starts_at=now - timedelta(hours=1), expires_at=now + timedelta(hours=1),
    )])
    await db.flush()
    body = request(item, {"province_id": 1}, promo="REGIONALTEST")
    quote = await create_quote(db, user_id=None, guest_token=uuid4().hex, body=body)
    assert quote["shipping_discount"] == quote["shipping_fee"]
    assert quote["discount_amount"] == discount
    assert quote["free_shipping_source"] == source
    assert "free_shipping_remaining" not in quote
    assert quote["total_amount"] == 50_000 - discount


async def test_admin_rule_crud_and_validation(db):
    app = FastAPI()
    app.include_router(router)
    install_validation_handlers(app)

    async def session():
        yield db
        await db.commit()

    app.dependency_overrides[get_db] = session

    async def denied():
        raise HTTPException(403)

    app.dependency_overrides[require_shop_staff] = denied
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.get(RULES_URL)).status_code == 403
        app.dependency_overrides[require_shop_staff] = lambda: object()
        assert (await client.get(RULES_URL)).json() == []
        payload = {
            "enabled": True, "minimum_subtotal": 100_000,
            "areas": [{"province_id": 1, "districts": [" Quận Đống Đa ", "dong da"]}, {"province_id": 2}],
        }
        for invalid, field in [
            ({"minimum_subtotal": -1}, "minimum_subtotal"),
            ({"areas": [{"province_id": 999}]}, "province_id"),
            ({"areas": []}, "areas"),
            ({"areas": [{"province_id": 1}, {"province_id": 1}]}, ""),
            ({"areas": [{"province_id": 1, "districts": [" "]}]}, "districts"),
        ]:
            response = await client.post(RULES_URL, json={**payload, **invalid})
            assert response.status_code == 422
            issue = response.json()["errors"][0]
            assert issue["field"].rsplit(".", 1)[-1] == field
            assert not issue["message"].isascii()
        created = await client.post(RULES_URL, json=payload)
        assert created.status_code == 201
        saved = created.json()
        assert saved["areas"] == [{"province_id": 1, "districts": ["Quận Đống Đa"]},
                                  {"province_id": 2, "districts": []}]
        url = f"{RULES_URL}/{saved['id']}"
        changed = await client.put(url, json={**payload, "enabled": False, "minimum_subtotal": 50_000})
        assert changed.status_code == 200
        assert changed.json()["enabled"] is False
        assert changed.json()["minimum_subtotal"] == 50_000
        assert (await client.get(RULES_URL)).json() == [changed.json()]
        assert (await client.delete(url)).status_code == 204
        assert (await client.delete(url)).status_code == 404
        assert (await client.get(RULES_URL)).json() == []


class _FakeRulesDb:
    def __init__(self, rows):
        self.rows = rows

    async def execute(self, _stmt):
        return list(self.rows)


@pytest.mark.parametrize(
    "districts,district,address_text,expected",
    [
        (["Cầu Giấy"], "", "Số 1 Trần Duy Hưng, Cầu Giấy, Hà Nội", True),
        (["Quận Cầu Giấy"], None, "Số 1 Trần Duy Hưng, Cầu Giấy, Hà Nội", True),
        (["Cầu Giấy"], "", "Số 1 Láng, Đống Đa", False),
        (["La"], "", "Số 1 Láng, Đống Đa", False),
        ([], "", "Số 1 Láng, Đống Đa", True),
        (["Cầu Giấy"], "Quận Cầu Giấy", "Số 1 Láng, Đống Đa", True),
        (["Cầu Giấy"], "Đống Đa", "Số 1 Trần Duy Hưng, Cầu Giấy, Hà Nội", False),
        (["Quận 1"], "", "Số 1 Lê Lợi, Quận 3, TP HCM", False),
        (["Quận 1"], "", "12 Nguyễn Huệ, Q1", True),
        (["Quận 1"], "", "12 Nguyễn Huệ, quận 1", True),
        (["Quận 1"], "", "12 Nguyễn Huệ, Q.1", True),
        (["Quận 1"], "", "12 Nguyễn Huệ, Q 1", True),
        (["Quận 1"], "", "12 Nguyễn Huệ, Q. 1", True),
        (["Quận 1"], "", "12 Nguyễn Huệ, Quận 10", False),
        (["Quận 1"], "1", "Số 1 Lê Lợi, Quận 3, TP HCM", True),
    ],
)
def test_area_matches(districts, district, address_text, expected):
    area = {"province_id": 1, "districts": districts}
    assert area_matches(area, district, address_text) is expected


@pytest.mark.parametrize(
    "address,areas,expected",
    [
        (
            {"province_id": 1, "full_address": "Số 1 Trần Duy Hưng, Cầu Giấy, Hà Nội"},
            [{"province_id": 1, "districts": ["Cầu Giấy"]}],
            150_000,
        ),
        (
            {"province_id": 1, "full_address": "Số 1 Láng, Đống Đa"},
            [{"province_id": 1, "districts": ["Cầu Giấy"]}],
            None,
        ),
        (
            {"province_id": 1, "full_address": "Số 1 Láng, Đống Đa"},
            [{"province_id": 1, "districts": []}],
            150_000,
        ),
        (
            {"province_id": 1, "district": "Cầu Giấy", "full_address": "Số 1 Láng, Đống Đa"},
            [{"province_id": 1, "districts": ["Quận Cầu Giấy"]}],
            150_000,
        ),
        (
            {"province_id": 1, "district": "Đống Đa", "full_address": "Số 1 Trần Duy Hưng, Cầu Giấy, Hà Nội"},
            [{"province_id": 1, "districts": ["Cầu Giấy"]}],
            None,
        ),
        (
            {"province_id": 1, "street": "Số 1 Trần Duy Hưng", "ward": "Trung Hòa, Cầu Giấy"},
            [{"province_id": 1, "districts": ["Cầu Giấy"]}],
            150_000,
        ),
    ],
)
async def test_regional_minimum_address_text(address, areas, expected):
    fake_db = _FakeRulesDb([(150_000, areas)])
    assert await regional_minimum(fake_db, address) == expected


class _FakeScalarsResult:
    def __init__(self, rows):
        self._rows = list(rows)

    def all(self):
        return list(self._rows)


class _FakeScalarsDb:
    def __init__(self, rows):
        self._rows = list(rows)

    async def scalars(self, _stmt):
        return _FakeScalarsResult(self._rows)


def test_build_free_zones_filters_and_sorts():
    rules = [
        FreeShippingRule(
            id=10,
            enabled=True,
            minimum_subtotal=300_000,
            areas=[
                {"province_id": 4, "districts": []},
                {"province_id": 999, "districts": ["Unknown"]},
            ],
        ),
        FreeShippingRule(
            id=5,
            enabled=False,
            minimum_subtotal=0,
            areas=[{"province_id": 2, "districts": []}],
        ),
        FreeShippingRule(
            id=3,
            enabled=True,
            minimum_subtotal=0,
            areas=[{"province_id": 4, "districts": []}],
        ),
        FreeShippingRule(
            id=1,
            enabled=True,
            minimum_subtotal=0,
            areas=[{"province_id": 1, "districts": ["Cầu Giấy", "Đống Đa"]}],
        ),
        FreeShippingRule(
            id=11,
            enabled=True,
            minimum_subtotal=50_000,
            areas=[{"province_id": 999, "districts": []}],
        ),
    ]
    assert build_free_zones(rules) == [
        {
            "minimum_subtotal": 0,
            "areas": [
                {
                    "province_id": 1,
                    "province_name": "Hà Nội",
                    "districts": ["Cầu Giấy", "Đống Đa"],
                }
            ],
        },
        {
            "minimum_subtotal": 0,
            "areas": [
                {
                    "province_id": 4,
                    "province_name": "Hải Phòng",
                    "districts": [],
                }
            ],
        },
        {
            "minimum_subtotal": 300_000,
            "areas": [
                {
                    "province_id": 4,
                    "province_name": "Hải Phòng",
                    "districts": [],
                }
            ],
        },
    ]


async def test_public_free_zones_endpoint_no_auth():
    app = FastAPI()
    app.include_router(public_router)
    rows = [
        FreeShippingRule(
            id=1,
            enabled=True,
            minimum_subtotal=0,
            areas=[{"province_id": 1, "districts": ["Cầu Giấy"]}, {"province_id": 999, "districts": []}],
        ),
        FreeShippingRule(
            id=2,
            enabled=True,
            minimum_subtotal=200_000,
            areas=[{"province_id": 4, "districts": []}],
        ),
    ]
    app.dependency_overrides[get_db] = lambda: _FakeScalarsDb(rows)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        res = await client.get("/api/v1/shipping/free-zones")
        assert res.status_code == 200
        assert res.headers.get("cache-control") == "public, max-age=30"
        assert res.json() == {
            "zones": [
                {
                    "minimum_subtotal": 0,
                    "areas": [
                        {
                            "province_id": 1,
                            "province_name": "Hà Nội",
                            "districts": ["Cầu Giấy"],
                        }
                    ],
                },
                {
                    "minimum_subtotal": 200_000,
                    "areas": [
                        {
                            "province_id": 4,
                            "province_name": "Hải Phòng",
                            "districts": [],
                        }
                    ],
                },
            ]
        }


async def test_public_free_zones_db(db):
    db.add_all(
        [
            FreeShippingRule(enabled=False, minimum_subtotal=0, areas=[{"province_id": 2, "districts": []}]),
            FreeShippingRule(enabled=True, minimum_subtotal=300_000, areas=[{"province_id": 4, "districts": []}]),
            FreeShippingRule(enabled=True, minimum_subtotal=0, areas=[{"province_id": 1, "districts": ["Cầu Giấy"]}]),
        ]
    )
    await db.flush()
    app = FastAPI()
    app.include_router(public_router)
    app.dependency_overrides[get_db] = lambda: db
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        res = await client.get("/api/v1/shipping/free-zones")
        assert res.status_code == 200
        assert res.headers.get("cache-control") == "public, max-age=30"
        assert res.json() == {
            "zones": [
                {
                    "minimum_subtotal": 0,
                    "areas": [{"province_id": 1, "province_name": "Hà Nội", "districts": ["Cầu Giấy"]}],
                },
                {
                    "minimum_subtotal": 300_000,
                    "areas": [{"province_id": 4, "province_name": "Hải Phòng", "districts": []}],
                },
            ]
        }
