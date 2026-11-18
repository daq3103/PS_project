"""Order workflow tests against disposable PostgreSQL."""

import os
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import BackgroundTasks, HTTPException, Request
from sqlalchemy import select, update
from test_commerce_plan import body, catalog
from test_community import sessions, user

from app.core.deps import AuthContext
from app.models.commerce import Order, OrderStatusHistory
from app.models.operations import CommerceJob
from app.modules.order import router
from app.modules.order.checkout import create_quote
from app.worker import commerce_outbox, order_notifications, tasks
from app.worker.order_notifications import queue_cod_expiry_warnings

pytestmark = pytest.mark.skipif(
    not os.environ.get("COMMUNITY_TEST_DATABASE"), reason="isolated PostgreSQL required"
)


async def guest_checkout(factory, monkeypatch, email=None):
    _, variant, _ = await catalog(factory)
    request_body = body(variant, customer_email=email)
    guest = uuid4().hex
    async with factory() as db:
        quote = await create_quote(db, user_id=None, guest_token=guest, body=request_body)
        await db.commit()
    wake = AsyncMock()
    monkeypatch.setattr(router, "enforce_rate_limit", AsyncMock())
    monkeypatch.setattr(router.job_enqueue, "wake_commerce_worker", wake)
    request = Request({"type": "http", "headers": [], "client": ("127.0.0.1", 1234)})
    background = BackgroundTasks()
    async with factory() as db:
        order = await router.checkout_endpoint(
            request_body.model_copy(update={"quote_id": quote["quote_id"]}),
            request, background, AuthContext(None, guest), db,
        )
    wake.assert_not_awaited()
    return order, background, wake


async def test_guest_email_and_shop_jobs_are_committed_before_worker_wakeup(monkeypatch):
    factory = sessions()
    order, background, wake = await guest_checkout(factory, monkeypatch, "guest@example.com")
    async with factory() as db:
        stored = await db.get(Order, order.id)
        jobs = (await db.scalars(select(CommerceJob).where(
            CommerceJob.payload["order_id"].as_string() == str(order.id)
        ))).all()
    assert stored.user_id is None
    assert stored.customer_email == "guest@example.com"
    assert {job.business_key for job in jobs} == {
        f"send_order_confirmation_email:{order.id}",
        f"notify_shop_order:new:telegram:{order.id}",
        f"notify_shop_order:new:email:{order.id}",
    }
    await background()
    wake.assert_awaited_once()


@pytest.mark.parametrize("method, duration", [("vietqr", "15 phút"), ("cod", "24 giờ")])
async def test_expiry_reason_and_customer_outbox(monkeypatch, method, duration):
    factory = sessions()
    order, _, _ = await guest_checkout(factory, monkeypatch, "guest@example.com")
    async with factory() as db:
        stored = await db.get(Order, order.id)
        stored.payment_method = method
        stored.reservation_expires_at = datetime.now(UTC) - timedelta(minutes=1)
        await db.commit()

    monkeypatch.setattr(tasks, "AsyncSessionLocal", factory)
    await tasks.expire_pending_reservations({})

    async with factory() as db:
        stored = await db.get(Order, order.id)
        history = await db.scalar(select(OrderStatusHistory).where(
            OrderStatusHistory.order_id == order.id, OrderStatusHistory.to_status == "cancelled"
        ))
        job = await db.scalar(select(CommerceJob).where(
            CommerceJob.business_key == f"send_order_status_email:{order.id}:cancelled"
        ))
    expected = f"Hệ thống tự hủy đơn vì đã hết thời hạn giữ hàng {duration}."
    assert stored.status == "cancelled"
    assert stored.cancel_reason == history.note == job.payload["note"] == expected


@pytest.mark.parametrize("payment_status", ["unpaid", "underpaid"])
async def test_transfer_cannot_be_confirmed_before_full_payment(monkeypatch, payment_status):
    factory = sessions()
    order, _, _ = await guest_checkout(factory, monkeypatch)
    staff = await user(factory, "warehouse_staff")
    async with factory() as db:
        stored = await db.get(Order, order.id)
        stored.payment_method = "vietqr"
        stored.payment_status = payment_status
        await db.commit()
        with pytest.raises(HTTPException) as error:
            await router.confirm_order(order.id, staff, db)
        assert error.value.status_code == 403
        await db.rollback()
    async with factory() as db:
        assert (await db.get(Order, order.id)).status == "pending"


async def test_cod_warning_only_within_four_hours_and_once_per_channel(monkeypatch):
    factory = sessions()
    order, _, _ = await guest_checkout(factory, monkeypatch)
    now = datetime.now(UTC)
    async with factory() as db:
        stored = await db.get(Order, order.id)
        stored.reservation_expires_at = now + timedelta(hours=4, minutes=1)
        await db.commit()

    async def scan(at):
        async with factory() as db:
            await queue_cod_expiry_warnings(db, at)
            await db.commit()
            return (await db.scalars(select(CommerceJob.business_key).where(
                CommerceJob.business_key.like(f"notify_shop_order:cod_expiry:%:{order.id}")
            ))).all()

    assert await scan(now) == []
    expected = {
        f"notify_shop_order:cod_expiry:telegram:{order.id}",
        f"notify_shop_order:cod_expiry:email:{order.id}",
    }
    assert set(await scan(now + timedelta(minutes=1))) == expected
    assert set(await scan(now + timedelta(minutes=2))) == expected

    async with factory() as db:
        await db.execute(
            update(CommerceJob).where(CommerceJob.business_key.in_(expected)).values(
                created_at=now - timedelta(days=1),
            )
        )
        await db.commit()

    async def send(ctx, order_id, event, channel):
        if event == "cod_expiry" and channel == "telegram":
            raise RuntimeError("provider response lost")
        return {"status": "sent"}

    send_mock = AsyncMock(side_effect=send)
    monkeypatch.setattr(order_notifications, "notify_shop_order", send_mock)
    monkeypatch.setattr(commerce_outbox, "AsyncSessionLocal", factory)
    await commerce_outbox.dispatch_commerce_jobs({})
    await commerce_outbox.dispatch_commerce_jobs({})
    calls = [
        call.kwargs["channel"] for call in send_mock.await_args_list
        if call.kwargs["order_id"] == str(order.id) and call.kwargs["event"] == "cod_expiry"
    ]
    assert sorted(calls) == ["email", "telegram"]
    async with factory() as db:
        states = dict((await db.execute(
            select(CommerceJob.business_key, CommerceJob.status)
            .where(CommerceJob.business_key.in_(expected))
        )).all())
    assert states == {
        f"notify_shop_order:cod_expiry:email:{order.id}": "completed",
        f"notify_shop_order:cod_expiry:telegram:{order.id}": "failed",
    }
