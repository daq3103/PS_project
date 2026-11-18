from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.modules.catalog import service
from app.modules.catalog.schemas import VariantCreate, VariantUpdate


def test_sale_original_price_is_optional_and_cannot_be_lower_than_selling_price():
    variant = dict(sku="SALE", title="Loại 1", price=80000, weight_grams=100)
    assert VariantCreate(**variant, compare_at_price=100000).compare_at_price == 100000
    assert VariantCreate(**variant).compare_at_price is None
    with pytest.raises(ValidationError):
        VariantCreate(**variant, compare_at_price=70000)


@pytest.mark.asyncio
async def test_partial_price_update_validates_against_persisted_original_price():
    variant = SimpleNamespace(product_id=uuid4(), price=80000, compare_at_price=100000)
    db = SimpleNamespace(get=AsyncMock(side_effect=[variant, SimpleNamespace(slug="sale")]), flush=AsyncMock())
    with pytest.raises(HTTPException) as error:
        await service.update_variant(db, uuid4(), VariantUpdate(price=120000))
    assert error.value.status_code == 422
    assert variant.price == 80000
    db.flush.assert_not_awaited()


@pytest.mark.asyncio
async def test_clearing_original_price_removes_sale_without_changing_selling_price():
    variant = SimpleNamespace(product_id=uuid4(), price=80000, compare_at_price=100000)
    db = SimpleNamespace(
        get=AsyncMock(side_effect=[variant, SimpleNamespace(slug="sale")]),
        flush=AsyncMock(),
        refresh=AsyncMock(),
    )
    await service.update_variant(db, uuid4(), VariantUpdate(compare_at_price=None))
    assert variant.price == 80000 and variant.compare_at_price is None


@pytest.mark.asyncio
async def test_stock_refresh_preserves_variant_original_price(monkeypatch):
    variant = SimpleNamespace(id=uuid4(), title="Loại 1", options={}, sku="SALE", cached_available_qty=3,
                              nearest_expiry_date=None, price=80000, compare_at_price=100000, is_active=True)
    monkeypatch.setattr(service, "get_product", AsyncMock(return_value=SimpleNamespace(variants=[variant])))
    rows = await service.product_stock_snapshot(None, uuid4())
    assert rows[0]["price"] == 80000 and rows[0]["compare_at_price"] == 100000
