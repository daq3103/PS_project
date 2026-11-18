from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI

from app.core.database import get_db
from app.core.deps import AuthContext, get_auth_context
from app.core.security import hash_token
from app.modules.order import router


@pytest.mark.asyncio
@pytest.mark.parametrize("route", ["track", "lookup"])
@pytest.mark.parametrize("viewer", ["owner", "guest", "other"])
async def test_only_authenticated_order_owner_receives_full_contact(monkeypatch, route, viewer):
    user_id, order_id = uuid4(), uuid4()
    order = SimpleNamespace(id=order_id, user_id=user_id, guest_token_hash=hash_token("fixture-guest"),
                            order_code="EPL3ONOL33", status="confirmed", payment_status="paid", total_amount=2000,
                            customer_name="Khách thử", customer_phone="0901234567", shipping_address={"full_address": "Hà Nội"},
                            created_at=datetime.now(UTC))
    auth = AuthContext(user=SimpleNamespace(id=user_id if viewer == "owner" else uuid4()) if viewer != "guest" else None,
                       guest_token="fixture-guest" if viewer == "guest" else None)
    db = SimpleNamespace(scalar=AsyncMock(return_value=order), get=AsyncMock(return_value=order),
                         scalars=AsyncMock(return_value=SimpleNamespace(all=lambda: [])))
    monkeypatch.setattr(router, "enforce_rate_limit", AsyncMock())
    from app.modules.order import tracking
    monkeypatch.setattr(tracking, "read_tracking_token", lambda token: order_id)
    app = FastAPI()
    app.include_router(router.router)
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_auth_context] = lambda: auth
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get("/api/v1/orders/track", params={"order_code": "EPL3ONOL33", "phone": "0901234567"}) if route == "track" else await client.post("/api/v1/orders/lookup", json={"token": "fixture-tracking-token-long-enough"})
    if viewer == "other" and route == "track":
        assert response.status_code == 404
        return
    assert response.status_code == 200
    data = response.json()
    if viewer == "owner":
        assert data["customer_phone"] == "0901234567"
        assert data["shipping_address"]["full_address"] == "Hà Nội"
    else:
        assert data["customer_phone"] is None
        assert "full_address" not in data["shipping_address"]
    assert data["customer_phone_masked"] != "0901234567"
