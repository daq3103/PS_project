import base64
from io import BytesIO
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from PIL import Image
from pydantic import ValidationError

from app.modules.order import checkout
from app.modules.order.schemas import CheckoutRequest
from app.modules.payment.qr import payment_qr_image


def test_provider_qr_is_a_local_png_without_an_image_service():
    url = payment_qr_image("000201010212540410005802VN6304ABCD")
    image = Image.open(BytesIO(base64.b64decode(url.split(",", 1)[1])))
    assert image.format == "PNG"
    assert image.width == image.height and image.width >= 150


@pytest.mark.parametrize("payload", ["https://example.com/image", "", "000201" + "a" * 2050, "000201中文", None])
def test_invalid_qr_payload_is_rejected(payload):
    with pytest.raises(ValueError):
        payment_qr_image(payload)


@pytest.mark.asyncio
async def test_buy_now_does_not_touch_existing_cart(monkeypatch):
    get_cart = AsyncMock()
    monkeypatch.setattr(checkout.cart_service, "_get_or_create_cart", get_cart)
    session = SimpleNamespace(execute=AsyncMock())
    await checkout.clear_checkout_cart(session, user_id=None, guest_token="guest", direct_items=[object()])
    get_cart.assert_not_awaited()
    session.execute.assert_not_awaited()


@pytest.mark.asyncio
async def test_normal_cart_checkout_still_clears_purchased_cart(monkeypatch):
    from uuid import uuid4
    get_cart = AsyncMock(return_value=(SimpleNamespace(id=uuid4()), None))
    monkeypatch.setattr(checkout.cart_service, "_get_or_create_cart", get_cart)
    session = SimpleNamespace(execute=AsyncMock())
    await checkout.clear_checkout_cart(session, user_id=None, guest_token="guest", direct_items=None)
    session.execute.assert_awaited_once()


def test_empty_direct_selection_cannot_fall_back_to_cart():
    with pytest.raises(ValidationError) as exc:
        CheckoutRequest.model_validate({"items": []})
    assert any(error["loc"] == ("items",) and error["type"] == "too_short" for error in exc.value.errors())


@pytest.mark.asyncio
async def test_worker_persists_qr_for_existing_payment_and_retry_does_not_duplicate(monkeypatch):
    from datetime import UTC, datetime, timedelta
    from unittest.mock import MagicMock
    from uuid import uuid4

    from app.modules.payment.payos import PayOSProvider
    from app.worker import tasks

    order_id, payment_id = uuid4(), uuid4()
    order = SimpleNamespace(id=order_id, order_code="TEST000001", total_amount=1000,
                            status="pending", reservation_expires_at=datetime.now(UTC) + timedelta(minutes=15))
    payment = SimpleNamespace(id=payment_id, provider="payos", external_transaction_id=None, qr_code_url=None)
    async def get_model(model, identifier):
        return order if identifier == order_id else payment
    session = SimpleNamespace(get=AsyncMock(side_effect=get_model), scalar=AsyncMock(return_value=payment), commit=AsyncMock())
    context = MagicMock()
    context.__aenter__ = AsyncMock(return_value=session)
    context.__aexit__ = AsyncMock(return_value=False)
    monkeypatch.setattr(tasks, "AsyncSessionLocal", lambda: context)
    create = AsyncMock(return_value={"paymentLinkId": "fixture-link", "checkoutUrl": "https://pay.payos.vn/web/fixture",
                                   "qrCode": "000201010212540410005802VN6304ABCD"})
    monkeypatch.setattr(PayOSProvider, "create_or_get", create)
    assert (await tasks.create_vietqr_payment_job({}, str(order_id)))["status"] == "created"
    assert payment.qr_code_url.startswith("data:image/png;base64,")
    assert payment.raw_response["provider_order_code"] == int(order.order_code, 36)
    assert (await tasks.create_vietqr_payment_job({}, str(order_id)))["status"] == "already_created"
    create.assert_awaited_once()
