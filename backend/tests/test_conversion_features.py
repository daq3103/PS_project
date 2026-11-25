from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException, Response
from pydantic import ValidationError

from app.core.deps import AuthContext
from app.modules.cart import router as cart_router
from app.modules.cart import service as cart_service
from app.modules.cart.schemas import CartItemAdd, CartOut
from app.modules.catalog import router as catalog_router
from app.modules.catalog import service as catalog_service
from app.modules.catalog.schemas import ProductStockOut, PublicReviewItemOut


def test_mask_reviewer_name_vietnamese_and_edge_cases():
    assert catalog_service.mask_reviewer_name("Nguyễn Văn An") == "Nguyễn V***"
    assert catalog_service.mask_reviewer_name("Đặng Thị Ánh") == "Đặng T***"
    assert catalog_service.mask_reviewer_name("  Trần   Minh   Quân  ") == "Trần M***"
    assert catalog_service.mask_reviewer_name("Linh") == "L***"
    assert catalog_service.mask_reviewer_name("A") == "A***"
    assert catalog_service.mask_reviewer_name("") == "Khách ***"
    assert catalog_service.mask_reviewer_name("   ") == "Khách ***"
    assert catalog_service.mask_reviewer_name("Nguyễn ***") == "Nguyễn ***"


@pytest.mark.asyncio
async def test_stock_snapshot_includes_low_stock_threshold_and_schema(monkeypatch):
    pid = uuid4()
    v_low = SimpleNamespace(
        id=uuid4(),
        title="Túi 1kg",
        options={"unit": "túi"},
        sku="SKU-LOW",
        low_stock_threshold=3,
        cached_available_qty=2,
        nearest_expiry_date=None,
        price=120000,
        compare_at_price=150000,
        is_active=True,
    )
    v_default = SimpleNamespace(
        id=uuid4(),
        title="Túi 5kg",
        options={},
        sku="SKU-DEF",
        cached_available_qty=10,
        nearest_expiry_date=None,
        price=500000,
        compare_at_price=None,
        is_active=True,
    )
    monkeypatch.setattr(
        catalog_service,
        "get_product",
        AsyncMock(return_value=SimpleNamespace(variants=[v_low, v_default])),
    )

    rows = await catalog_service.product_stock_snapshot(None, pid)
    validated = ProductStockOut(product_id=str(pid), variants=rows)
    assert validated.variants[0].low_stock_threshold == 3
    assert validated.variants[0].cached_available_qty == 2
    assert validated.variants[0].unit == "túi"
    assert validated.variants[1].low_stock_threshold == 5
    assert validated.variants[1].unit == "cái"


@pytest.mark.asyncio
async def test_public_product_reviews_returns_masked_approved_items():
    now = datetime(2026, 11, 20, 10, 0, tzinfo=UTC)
    r1 = SimpleNamespace(
        id=uuid4(),
        reviewer_name="Nguyễn Văn Bình",
        rating=5,
        content="Đóng gói kỹ, mèo rất thích.",
        created_at=now,
    )
    r2 = SimpleNamespace(
        id=uuid4(),
        reviewer_name="Lê Thảo",
        rating=4,
        content="Giao hàng nhanh.",
        created_at=now,
    )

    exec_result = MagicMock()
    exec_result.one.return_value = (2, Decimal("4.50"))
    scalars_result = MagicMock()
    scalars_result.all.return_value = [r1, r2]
    session = SimpleNamespace(
        execute=AsyncMock(return_value=exec_result),
        scalars=AsyncMock(return_value=scalars_result),
    )

    out = await catalog_service.list_public_product_reviews(session, uuid4(), limit=20)
    assert out.count == 2
    assert out.average == 4.5
    assert [item.reviewer_name for item in out.items] == ["Nguyễn V***", "Lê T***"]
    assert [item.rating for item in out.items] == [5, 4]


@pytest.mark.asyncio
async def test_public_product_reviews_empty_never_fabricates_data():
    exec_result = MagicMock()
    exec_result.one.return_value = (0, None)
    session = SimpleNamespace(
        execute=AsyncMock(return_value=exec_result),
        scalars=AsyncMock(),
    )

    out = await catalog_service.list_public_product_reviews(session, uuid4(), limit=20)
    assert out.count == 0
    assert out.average == 0.0
    assert out.items == []
    session.scalars.assert_not_awaited()


@pytest.mark.asyncio
async def test_get_product_reviews_router_rejects_inactive_product(monkeypatch):
    draft_product = SimpleNamespace(id=uuid4(), category_id=uuid4(), status="draft")
    monkeypatch.setattr(
        catalog_service, "get_product_by_slug", AsyncMock(return_value=draft_product)
    )
    session = SimpleNamespace(get=AsyncMock(return_value=SimpleNamespace(is_active=True)))

    with pytest.raises(HTTPException) as exc:
        await catalog_router.get_product_reviews("san-pham-nhap", session=session)
    assert exc.value.status_code == 404


def test_review_schema_rating_bounds():
    now = datetime.now(UTC)
    valid = PublicReviewItemOut(id=uuid4(), reviewer_name="Trần A***", rating=5, content="Tốt", created_at=now)
    assert valid.rating == 5
    with pytest.raises(ValidationError):
        PublicReviewItemOut(id=uuid4(), reviewer_name="Trần A***", rating=0, content=None, created_at=now)
    with pytest.raises(ValidationError):
        PublicReviewItemOut(id=uuid4(), reviewer_name="Trần A***", rating=6, content=None, created_at=now)


@pytest.mark.asyncio
async def test_guest_can_add_cart_item_without_login(monkeypatch):
    cart_id = uuid4()
    variant_id = uuid4()
    mock_add = AsyncMock(
        return_value=(CartOut(id=cart_id, items=[], item_count=2, subtotal=160000), "minted-guest-token")
    )
    monkeypatch.setattr(cart_service, "add_item", mock_add)

    response = Response()
    result = await cart_router.add_cart_item(
        body=CartItemAdd(variant_id=variant_id, qty=2),
        response=response,
        session=SimpleNamespace(),
        ctx=AuthContext(user=None, guest_token=None),
    )

    assert result.item_count == 2
    mock_add.assert_awaited_once()
    call_kwargs = mock_add.await_args.kwargs
    assert call_kwargs["user_id"] is None
    assert call_kwargs["variant_id"] == variant_id
    assert call_kwargs["qty"] == 2
    set_cookie_headers = response.headers.getlist("set-cookie")
    assert any("guest_token=minted-guest-token" in h for h in set_cookie_headers)
    assert any("csrf_token=" in h for h in set_cookie_headers)
