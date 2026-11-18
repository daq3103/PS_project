from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.modules.payment import reconcile
from app.modules.payment.payos import PayOSProvider


def fixture():
    order = SimpleNamespace(id=uuid4(), order_code="EPL3ONOL33", total_amount=2000,
                            status="pending", payment_status="unpaid")
    payment = SimpleNamespace(id=uuid4(), external_transaction_id="a" * 32, expected_amount=2000)
    data = {"id": "a" * 32, "orderCode": int(order.order_code, 36), "amount": 2000,
            "amountPaid": 2000, "status": "PAID", "transactions": [{"reference": "receipt-1", "amount": 2000}]}
    db = SimpleNamespace(get=AsyncMock(return_value=order), scalar=AsyncMock(return_value=payment),
                         commit=AsyncMock(), refresh=AsyncMock())
    return order, payment, data, db


@pytest.mark.parametrize("field,value", [("id", "wrong-link"), ("orderCode", 1), ("amount", 3000),
                                          ("currency", "USD"), ("amountPaid", 1999), ("amountPaid", True),
                                          ("transactions", []), ("transactions", {}),
                                          ("transactions", [{"reference": "r", "amount": -1}]),
                                          ("transactions", [{"reference": "r", "amount": 1000}] * 2)])
def test_reconciliation_rejects_unmatched_or_inconsistent_receipts(field, value):
    order, payment, data, _ = fixture()
    data[field] = value
    with pytest.raises(ValueError):
        reconcile.verified_transactions(data, order, payment)


@pytest.mark.asyncio
async def test_missed_receipt_uses_provider_request_and_shared_webhook_dedup(monkeypatch):
    from app.modules.payment import router

    order, payment, data, db = fixture()
    request = AsyncMock(return_value=data)
    save = AsyncMock(return_value=uuid4())
    apply = AsyncMock()
    monkeypatch.setattr(PayOSProvider, "request", request)
    monkeypatch.setattr(router, "save_event", save)
    monkeypatch.setattr(reconcile, "apply_receipt", apply)
    result = await reconcile.reconcile_payos_order(db, order.id)
    request.assert_awaited_once_with("GET", f"/v2/payment-requests/{int(order.order_code, 36)}")
    apply.assert_awaited_once_with(db, payment.id, 2000)
    assert save.call_args.args[1:3] == ("payos", "receipt-1")
    assert result["applied"] == 1


@pytest.mark.asyncio
async def test_webhook_already_recorded_receipt_is_not_added_again(monkeypatch):
    from app.modules.payment import router

    order, payment, data, db = fixture()
    event = SimpleNamespace(process_status="processed", payload={"reference": "receipt-1", "amount": 2000,
                            "orderCode": data["orderCode"], "currency": "VND"})
    db.scalar.side_effect = [payment, event]
    apply = AsyncMock()
    monkeypatch.setattr(PayOSProvider, "request", AsyncMock(return_value=data))
    monkeypatch.setattr(router, "save_event", AsyncMock(return_value=None))
    monkeypatch.setattr(reconcile, "apply_receipt", apply)
    result = await reconcile.reconcile_payos_order(db, order.id)
    assert result["applied"] == 0
    apply.assert_not_awaited()


@pytest.mark.asyncio
async def test_signature_or_provider_error_never_records_payment(monkeypatch):
    from app.modules.payment import router

    order, _, _, db = fixture()
    save, apply = AsyncMock(), AsyncMock()
    monkeypatch.setattr(PayOSProvider, "request", AsyncMock(side_effect=RuntimeError("signature mismatch")))
    monkeypatch.setattr(router, "save_event", save)
    monkeypatch.setattr(reconcile, "apply_receipt", apply)
    with pytest.raises(RuntimeError):
        await reconcile.reconcile_payos_order(db, order.id)
    save.assert_not_awaited()
    apply.assert_not_awaited()


@pytest.mark.asyncio
async def test_receipt_received_before_payment_was_saved_can_be_recovered(monkeypatch):
    from app.modules.payment import router

    order, payment, data, db = fixture()
    event = SimpleNamespace(process_status="failed", error_message="payment_not_found", payload={
        "reference": "receipt-1", "amount": 2000, "orderCode": data["orderCode"], "currency": "VND",
    })
    db.scalar.side_effect = [payment, event]
    apply = AsyncMock()
    monkeypatch.setattr(PayOSProvider, "request", AsyncMock(return_value=data))
    monkeypatch.setattr(router, "save_event", AsyncMock(return_value=None))
    monkeypatch.setattr(reconcile, "apply_receipt", apply)
    await reconcile.reconcile_payos_order(db, order.id)
    apply.assert_awaited_once_with(db, payment.id, 2000)
    assert event.process_status == "processed" and event.error_message is None


@pytest.mark.asyncio
async def test_existing_receipt_for_different_order_cannot_be_reassigned(monkeypatch):
    from app.modules.payment import router

    order, payment, data, db = fixture()
    event = SimpleNamespace(process_status="failed", error_message="payment_not_found", payload={
        "reference": "receipt-1", "amount": 2000, "orderCode": 999, "currency": "VND",
    })
    db.scalar.side_effect = [payment, event]
    apply = AsyncMock()
    monkeypatch.setattr(PayOSProvider, "request", AsyncMock(return_value=data))
    monkeypatch.setattr(router, "save_event", AsyncMock(return_value=None))
    monkeypatch.setattr(reconcile, "apply_receipt", apply)
    with pytest.raises(ValueError, match="existing_receipt_mismatch"):
        await reconcile.reconcile_payos_order(db, order.id)
    apply.assert_not_awaited()


@pytest.mark.asyncio
async def test_background_reconciliation_continues_after_provider_failure(monkeypatch):
    from unittest.mock import MagicMock

    from app.modules.payment import payos
    from app.worker import tasks

    first, second = uuid4(), uuid4()
    db = SimpleNamespace(execute=AsyncMock(side_effect=[SimpleNamespace(all=lambda: [(uuid4(), first), (uuid4(), second)]), None, None]),
                         commit=AsyncMock(), rollback=AsyncMock())
    context = MagicMock()
    context.__aenter__ = AsyncMock(return_value=db)
    context.__aexit__ = AsyncMock(return_value=False)
    monkeypatch.setattr(tasks, "AsyncSessionLocal", lambda: context)
    monkeypatch.setattr(tasks, "get_settings", lambda: SimpleNamespace(payment_provider="payos"))
    monkeypatch.setattr(payos, "online_available", lambda: True)
    run = AsyncMock(side_effect=[RuntimeError("provider unavailable"), {"status": "reconciled"}])
    monkeypatch.setattr(reconcile, "reconcile_payos_order", run)
    result = await tasks.reconcile_payos_payments({})
    assert result == {"checked": 1, "failed": 1}
    assert run.await_count == 2
    db.rollback.assert_awaited_once()
