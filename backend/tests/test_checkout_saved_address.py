from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest

from app.models.user import CustomerAddress
from app.modules.customer.address_router import AddressUpdate, update_address
from app.modules.order.checkout import save_first_checkout_address
from app.modules.order.schemas import CheckoutRequest


def request(shipping=None):
    return CheckoutRequest(idempotency_key="fixture-address-save", customer_name="Người nhận",
                           customer_phone="0901234567", customer_email="recipient@example.com",
                           shipping_address=shipping or {"full_address": "Hà Nội"}, payment_method="cod")


@pytest.mark.asyncio
async def test_first_checkout_saves_default_shipping_contact_without_changing_account_identity():
    user_id = uuid4()
    session = SimpleNamespace(execute=AsyncMock(), scalar=AsyncMock(return_value=None), add=Mock())
    await save_first_checkout_address(session, user_id=user_id, body=request())
    saved = session.add.call_args.args[0]
    assert isinstance(saved, CustomerAddress)
    assert saved.user_id == user_id
    assert saved.recipient_name == "Người nhận"
    assert saved.recipient_phone == "0901234567"
    assert saved.full_address == "Hà Nội"
    assert saved.is_default is True
    assert session.add.call_count == 1  # No User/email/phone identity mutation.


@pytest.mark.asyncio
async def test_existing_address_is_preserved_when_buying_for_another_recipient():
    session = SimpleNamespace(execute=AsyncMock(), scalar=AsyncMock(return_value=uuid4()), add=Mock())
    await save_first_checkout_address(session, user_id=uuid4(), body=request())
    session.add.assert_not_called()


@pytest.mark.asyncio
async def test_guest_checkout_does_not_save_to_an_account():
    session = SimpleNamespace(execute=AsyncMock(), scalar=AsyncMock(), add=Mock())
    await save_first_checkout_address(session, user_id=None, body=request())
    session.execute.assert_not_awaited()
    session.scalar.assert_not_awaited()
    session.add.assert_not_called()


@pytest.mark.asyncio
async def test_repeated_save_does_not_create_duplicate_address():
    session = SimpleNamespace(execute=AsyncMock(), scalar=AsyncMock(side_effect=[None, uuid4()]), add=Mock())
    user_id = uuid4()
    await save_first_checkout_address(session, user_id=user_id, body=request())
    await save_first_checkout_address(session, user_id=user_id, body=request())
    session.add.assert_called_once()


@pytest.mark.asyncio
async def test_structured_shipping_address_remains_available_as_free_text():
    session = SimpleNamespace(execute=AsyncMock(), scalar=AsyncMock(return_value=None), add=Mock())
    await save_first_checkout_address(session, user_id=uuid4(), body=request({
        "street": "228 Xuân Đông", "ward": "Phúc Lộc", "district": "", "province": "Hà Nội",
    }))
    assert session.add.call_args.args[0].full_address == "228 Xuân Đông, Phúc Lộc, Hà Nội"


@pytest.mark.asyncio
async def test_auto_saved_short_address_can_be_edited_in_address_book():
    user_id, address_id = uuid4(), uuid4()
    saved = CustomerAddress(id=address_id, user_id=user_id, recipient_name="Người nhận", recipient_phone="0901234567",
                            full_address="Hà Nội", street_address="", province_name="", district_name="", ward_name="",
                            province_id=0, district_id=0, ward_code="", is_default=True, created_at=datetime.now(UTC))
    session = SimpleNamespace(get=AsyncMock(return_value=saved), flush=AsyncMock())
    out = await update_address(address_id, AddressUpdate(full_address="Huế"), SimpleNamespace(id=user_id), session)
    assert out.full_address == "Huế"
