"""History and read-only payOS lookup regression tests."""

import asyncio
import os
from collections.abc import AsyncIterator
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import select
from test_commerce_plan import body, catalog, place, quoted
from test_community import sessions, user

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.security import create_access_token
from app.main import app
from app.models.commerce import Order
from app.models.fulfillment import Payment, WebhookEvent
from app.models.payos_transaction_log import PayOSTransactionLog
from app.modules.payment import reconcile
from app.modules.payment import router as webhook_module
from app.modules.payment.payos import PayOSProvider, signature
from app.modules.payment.transaction_log import NEWEST_FIRST

WEBHOOK = "/api/v1/webhooks/payos"
TRANSACTIONS = "/api/v1/admin/shop/transactions"
requires_postgres = pytest.mark.skipif(
    not os.environ.get("COMMUNITY_TEST_DATABASE"), reason="isolated PostgreSQL required"
)


@pytest.fixture
def checksum_key(monkeypatch):
    settings = get_settings()
    for name, value in {
        "payment_provider": "payos",
        "payos_client_id": "qa",
        "payos_api_key": "qa",
        "payos_checksum_key": "qa-synthetic-payOS-history-key",
        "app_public_url": "https://qa.example.com",
        "analytics_enabled": False,
    }.items():
        monkeypatch.setattr(settings, name, value)
    return settings.payos_checksum_key


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as test_client:
        yield test_client


@pytest.fixture
def factory(monkeypatch):
    factory = sessions()

    # The webhook commits explicitly. Keep the dependency equivalent to get_db.
    async def request_database():
        async with factory() as db:
            try:
                yield db
                await db.commit()
            except Exception:
                await db.rollback()
                raise

    monkeypatch.setitem(app.dependency_overrides, get_db, request_database)
    return factory


@pytest.fixture
async def shop_payment(factory):
    customer = await user(factory)
    _, variant, _ = await catalog(factory)
    order = await place(factory, customer, await quoted(factory, customer, body(variant)))
    async with factory.begin() as db:
        payment = Payment(
            order_id=order.id,
            provider="payos",
            transaction_type="charge",
            idempotency_key=uuid4().hex,
            expected_amount=order.total_amount,
            actual_amount=0,
            external_transaction_id="a" * 32,
        )
        db.add(payment)
    return order, payment


def receipt(**fields):
    return {
        "orderCode": 36**10,
        "amount": 1000,
        "reference": uuid4().hex,
        "code": "00",
        "currency": "VND",
        **fields,
    }


def linked_receipt(order, payment, **fields):
    return receipt(
        orderCode=int(order.order_code, 36),
        paymentLinkId=payment.external_transaction_id,
        **fields,
    )


async def post_receipt(client, key, data, *, supplied_signature=None):
    return await client.post(
        WEBHOOK,
        json={"data": data, "signature": supplied_signature or signature(data, key)},
    )


def bearer(account):
    return {
        "Authorization": "Bearer " + create_access_token(subject=str(account.id), role=account.role)
    }


@pytest.mark.parametrize(
    "fields,supplied_signature,expected_status",
    [
        ({}, "invalid", 401),
        ({"amount": 0}, None, 400),
        ({"code": "01"}, None, 200),
        ({"paymentLinkId": "wrong"}, None, 409),
    ],
)
async def test_invalid_webhooks_never_record_history(
    client, checksum_key, monkeypatch, fields, supplied_signature, expected_status
):
    session = SimpleNamespace(
        scalar=AsyncMock(return_value=SimpleNamespace(external_transaction_id="a" * 32))
    )

    async def database():
        yield session

    monkeypatch.setitem(app.dependency_overrides, get_db, database)
    record = AsyncMock()
    save = AsyncMock()
    monkeypatch.setattr(webhook_module, "record_transaction", record)
    monkeypatch.setattr(webhook_module, "save_event", save)
    response = await post_receipt(
        client, checksum_key, receipt(**fields), supplied_signature=supplied_signature
    )
    assert response.status_code == expected_status
    if expected_status == 200:
        assert response.json() == {"status": "ignored_unsuccessful"}
    record.assert_not_awaited()
    save.assert_not_awaited()


@requires_postgres
@pytest.mark.parametrize(
    "difference,payment_status,history_status,order_status",
    [
        (0, "succeeded", "matched", "confirmed"),
        (-1, "underpaid", "amount_mismatch", "pending"),
        (1, "overpaid", "amount_mismatch", "confirmed"),
    ],
)
async def test_linked_receipts_and_duplicates(
    client,
    checksum_key,
    factory,
    shop_payment,
    difference,
    payment_status,
    history_status,
    order_status,
):
    order, payment = shop_payment
    data = linked_receipt(
        order,
        payment,
        amount=payment.expected_amount + difference,
        description="Thanh toán đơn",
        counterAccountName="Nguyễn Văn A",
        counterAccountNumber="001234",
    )
    bad_signature = await post_receipt(client, checksum_key, data, supplied_signature="invalid")
    assert bad_signature.status_code == 401
    async with factory() as db:
        assert (
            await db.scalar(
                select(PayOSTransactionLog).where(
                    PayOSTransactionLog.reference == data["reference"]
                )
            )
            is None
        )

    response = await post_receipt(client, checksum_key, data)
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "payment_status": payment_status}
    duplicate = await post_receipt(client, checksum_key, data)
    assert duplicate.status_code == 200
    assert duplicate.json() == {"status": "duplicate_ignored"}

    async with factory() as db:
        assert (await db.get(Order, order.id)).status == order_status
        assert (await db.get(Payment, payment.id)).actual_amount == data["amount"]
        rows = (
            await db.scalars(
                select(PayOSTransactionLog)
                .where(PayOSTransactionLog.reference == data["reference"])
                .order_by(*NEWEST_FIRST)
            )
        ).all()
        assert [row.status for row in rows] == ["duplicate", history_status]
        for row in rows:
            assert (row.amount, row.order_code, row.reference) == (
                data["amount"],
                data["orderCode"],
                data["reference"],
            )
            assert (row.order_id, row.shop_order_code) == (order.id, order.order_code)
            assert row.description == data["description"]
            assert row.counter_account_name == data["counterAccountName"]
            assert row.counter_account_number == data["counterAccountNumber"]
            assert row.received_at.tzinfo is not None


@requires_postgres
async def test_cumulative_payment_is_matched_when_settled(
    client, checksum_key, factory, shop_payment
):
    order, payment = shop_payment
    for amount, expected in [(1, "underpaid"), (payment.expected_amount - 1, "succeeded")]:
        data = linked_receipt(order, payment, amount=amount)
        response = await post_receipt(client, checksum_key, data)
        assert response.json() == {"status": "ok", "payment_status": expected}
    async with factory() as db:
        rows = (
            await db.scalars(
                select(PayOSTransactionLog)
                .where(PayOSTransactionLog.order_id == order.id)
                .order_by(*NEWEST_FIRST)
            )
        ).all()
        assert [row.status for row in rows] == ["matched", "amount_mismatch"]
        assert (await db.get(Order, order.id)).status == "confirmed"


@requires_postgres
async def test_unmatched_webhooks_are_pruned_without_removing_events(client, checksum_key, factory):
    deliveries = [receipt() for _ in range(34)]
    for data in deliveries[:30]:
        response = await post_receipt(client, checksum_key, data)
        assert response.status_code == 200
        assert response.json() == {"status": "recorded_unmatched"}
    responses = await asyncio.gather(
        *(post_receipt(client, checksum_key, data) for data in deliveries[30:])
    )
    assert all(
        r.status_code == 200 and r.json() == {"status": "recorded_unmatched"} for r in responses
    )

    async with factory() as db:
        rows = (await db.scalars(select(PayOSTransactionLog).order_by(*NEWEST_FIRST))).all()
        assert len(rows) == 30
        assert {row.reference for row in rows[:4]} == {
            data["reference"] for data in deliveries[-4:]
        }
        assert [row.reference for row in rows[4:]] == [
            data["reference"] for data in reversed(deliveries[4:30])
        ]
        assert all(row.status == "order_not_found" and row.order_id is None for row in rows)
        assert rows[0].counter_account_number is None
        events = (
            await db.scalars(
                select(WebhookEvent).where(
                    WebhookEvent.provider == "payos",
                    WebhookEvent.external_event_id.in_([data["reference"] for data in deliveries]),
                )
            )
        ).all()
        assert len(events) == len(deliveries)
        assert all(
            event.process_status == "failed" and event.error_message == "payment_not_found"
            for event in events
        )


@requires_postgres
async def test_admin_history_filters_and_totals(client, checksum_key, factory, shop_payment):
    order, payment = shop_payment
    data = linked_receipt(order, payment, amount=payment.expected_amount)
    for item in (data, data, receipt()):
        assert (await post_receipt(client, checksum_key, item)).status_code == 200
    assert (await client.get(TRANSACTIONS)).status_code == 401
    customer = await user(factory)
    assert (await client.get(TRANSACTIONS, headers=bearer(customer))).status_code == 403

    warehouse = await user(factory, "warehouse_staff")
    support = await user(factory, "cskh_staff")
    response = await client.get(TRANSACTIONS, headers=bearer(warehouse))
    assert response.status_code == 200
    listing = response.json()
    assert listing["items"][0]["status"] == "order_not_found"
    assert listing["items"][1]["status"] == "duplicate"
    assert listing["matched_total"] == sum(
        row["amount"] for row in listing["items"] if row["status"] == "matched"
    )

    response = await client.get(TRANSACTIONS, params={"status": "matched"}, headers=bearer(support))
    assert response.status_code == 200
    matches = response.json()
    assert matches["matched_total"] == listing["matched_total"]
    assert all(row["status"] == "matched" for row in matches["items"])
    row = matches["items"][0]
    assert row["status_label"] == "Khớp đơn"
    assert row["order_code"] == str(data["orderCode"])
    assert row["order_id"] == str(order.id)
    assert row["shop_order_code"] == order.order_code

    response = await client.get(
        TRANSACTIONS, params={"status": "duplicate"}, headers=bearer(support)
    )
    assert response.json()["matched_total"] == 0
    assert all(row["status"] == "duplicate" for row in response.json()["items"])
    invalid = await client.get(TRANSACTIONS, params={"status": "invalid"}, headers=bearer(support))
    assert invalid.status_code == 422
    assert invalid.json()["errors"][0]["label"] == "Trạng thái"


async def test_lookup_returns_snapshot_without_settlement(client, checksum_key, monkeypatch):
    async def staff():
        return SimpleNamespace(role="warehouse_staff", staff_permissions=["warehouse"])

    monkeypatch.setitem(app.dependency_overrides, get_current_user, staff)
    provider = AsyncMock(
        return_value={
            "id": "a" * 32,
            "status": "PAID",
            "amount": 1000,
            "amountPaid": 1000,
            "transactions": [
                {
                    "reference": "bank-1",
                    "amount": 600,
                    "description": "Đợt 1",
                    "accountNumber": "99",
                },
                {"reference": "bank-2", "amount": 400},
            ],
        }
    )
    save, apply, reconcile_order, record = AsyncMock(), AsyncMock(), AsyncMock(), AsyncMock()
    monkeypatch.setattr(PayOSProvider, "request", provider)
    monkeypatch.setattr(webhook_module, "save_event", save)
    monkeypatch.setattr(webhook_module, "apply_receipt", apply)
    monkeypatch.setattr(webhook_module, "record_transaction", record)
    monkeypatch.setattr(reconcile, "reconcile_payos_order", reconcile_order)

    response = await client.get(f"{TRANSACTIONS}/123/payos")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "private, no-store"
    assert response.json() == {
        "status": "PAID",
        "amount": 1000,
        "amountPaid": 1000,
        "transactions": [
            {"reference": "bank-1", "amount": 600, "description": "Đợt 1"},
            {"reference": "bank-2", "amount": 400, "description": None},
        ],
    }
    provider.assert_awaited_once_with("GET", "/v2/payment-requests/123")
    for mocked in (save, apply, reconcile_order, record):
        mocked.assert_not_awaited()

    provider.return_value = {
        "status": "PENDING",
        "amount": 1000,
        "amountPaid": 0,
        "transactions": {},
    }
    response = await client.get(f"{TRANSACTIONS}/123/payos")
    assert response.json()["transactions"] == []

    provider.side_effect = RuntimeError("private provider diagnostic")
    response = await client.get(f"{TRANSACTIONS}/123/payos")
    assert response.status_code == 502
    assert response.json() == {"detail": "Không tra được giao dịch từ payOS. Vui lòng thử lại sau."}

    invalid = await client.get(f"{TRANSACTIONS}/0/payos")
    assert invalid.status_code == 422
    assert "không đúng định dạng" in invalid.json()["detail"]


async def test_lookup_requires_shop_permission(client, checksum_key, monkeypatch):
    provider = AsyncMock()
    monkeypatch.setattr(PayOSProvider, "request", provider)
    url = f"{TRANSACTIONS}/123/payos"
    assert (await client.get(url)).status_code == 401

    async def rescue_staff():
        return SimpleNamespace(role="warehouse_staff", staff_permissions=["rescue_finance"])

    monkeypatch.setitem(app.dependency_overrides, get_current_user, rescue_staff)
    assert (await client.get(url)).status_code == 403
    provider.assert_not_awaited()
