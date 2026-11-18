from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI, HTTPException

from app.core.database import get_db
from app.core.deps import AuthContext, get_auth_context
from app.modules.order import router as orders


@pytest.mark.asyncio
@pytest.mark.parametrize("order_status,payment_status,has_payment,expected_status,has_link", [
    ("pending", "unpaid", True, "pending", True),
    ("pending", "underpaid", True, "underpaid", True),
    ("confirmed", "paid", True, "succeeded", False),
    ("pending", "paid", True, "succeeded", False),
    ("confirmed", "overpaid", True, "overpaid", False),
    ("cancelled", "unpaid", True, "pending", False),
    ("pending", "unpaid", False, "preparing", False),
])
async def test_payment_status_is_authoritative_private_and_only_exposes_payable_links(
    monkeypatch, order_status, payment_status, has_payment, expected_status, has_link,
):
    order_id = uuid4()
    order = SimpleNamespace(status=order_status, payment_status=payment_status,
                            payment_method="vietqr", reservation_expires_at=None)
    authorized = AsyncMock(return_value=order)
    monkeypatch.setattr(orders, "get_order", authorized)
    payment = SimpleNamespace(status=expected_status, qr_code_url="data:image/png;base64,test", raw_response={"checkout_url": "https://pay.payos.vn/web/test"})
    db = SimpleNamespace(scalar=AsyncMock(return_value=payment if has_payment else None))
    app = FastAPI()
    app.include_router(orders.router)
    auth = AuthContext(user=None, guest_token="fixture-guest")
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_auth_context] = lambda: auth
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        # Browser return parameters must never become evidence of payment.
        response = await client.get(f"/api/v1/orders/{order_id}/payment?status=PAID&success=true")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "private, no-store"
    data = response.json()
    assert data["order_status"] == order_status
    assert data["payment_status"] == payment_status
    assert data["status"] == expected_status
    assert bool(data["checkout_url"]) == has_link
    assert bool(data["qr_code_url"]) == has_link
    authorized.assert_awaited_once_with(order_id, auth, db)


@pytest.mark.asyncio
async def test_payment_endpoint_does_not_read_payment_without_order_access(monkeypatch):
    denied = AsyncMock(side_effect=HTTPException(403, "Không có quyền xem đơn"))
    monkeypatch.setattr(orders, "get_order", denied)
    db = SimpleNamespace(scalar=AsyncMock())
    app = FastAPI()
    app.include_router(orders.router)
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_auth_context] = lambda: AuthContext(user=None, guest_token=None)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get(f"/api/v1/orders/{uuid4()}/payment")
    assert response.status_code == 403
    db.scalar.assert_not_awaited()
