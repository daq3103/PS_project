import json
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError

from app.core.address import delivery_address_error
from app.core.database import get_db
from app.core.deps import AuthContext, get_auth_context
from app.core.phone import valid_contact_phone
from app.modules.customer.address_router import AddressCreate, AddressUpdate
from app.modules.order import router as orders
from app.modules.order.schemas import CheckoutRequest

CASES = json.loads((Path(__file__).parent / "fixtures/delivery-inputs.json").read_text(encoding="utf-8"))
VALID_ADDRESS = "12 Nguyễn Trãi, phường Thanh Xuân, Hà Nội"


@pytest.mark.parametrize("address,valid", CASES["addresses"])
def test_free_form_address_in_checkout_and_address_book(address, valid):
    assert (not delivery_address_error(address)) == valid
    payload = dict(idempotency_key="fixture-validation", customer_name="Khách thử", customer_phone="0901234567",
                   shipping_address={"full_address": address}, payment_method="cod")
    if valid:
        assert CheckoutRequest(**payload).shipping_address["full_address"] == address.strip()
        assert AddressCreate(recipient_name="Khách thử", recipient_phone="0901234567", full_address=address).full_address == address.strip()
        assert AddressUpdate(full_address=address).full_address == address.strip()
    else:
        for build in [lambda: CheckoutRequest(**payload), lambda: AddressCreate(recipient_name="Khách thử", recipient_phone="0901234567", full_address=address), lambda: AddressUpdate(full_address=address)]:
            with pytest.raises(ValidationError):
                build()


@pytest.mark.parametrize("phone,valid", CASES["phones"])
def test_contact_phone_format_is_validated_server_side(phone, valid):
    assert valid_contact_phone(phone) == valid
    payload = dict(idempotency_key="fixture-validation", customer_name="Khách thử", customer_phone=phone,
                   shipping_address={"full_address": VALID_ADDRESS}, payment_method="cod")
    if valid:
        CheckoutRequest(**payload)
    else:
        with pytest.raises(ValidationError):
            CheckoutRequest(**payload)


def test_default_only_address_update_and_name_validation():
    assert AddressUpdate(is_default=True).model_dump(exclude_unset=True) == {"is_default": True}
    with pytest.raises(ValidationError):
        CheckoutRequest(idempotency_key="fixture-validation", customer_name="   ", customer_phone="0901234567",
                        shipping_address={"full_address": VALID_ADDRESS}, payment_method="cod")


@pytest.mark.asyncio
@pytest.mark.parametrize("route", ["/api/v1/checkout/quote", "/api/v1/checkout"])
async def test_direct_api_rejects_empty_address_before_order_creation(route):
    app = FastAPI()
    app.include_router(orders.router)
    app.dependency_overrides[get_db] = lambda: object()
    app.dependency_overrides[get_auth_context] = lambda: AuthContext(user=None, guest_token="fixture")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post(route, json={"idempotency_key": "fixture-validation", "customer_name": "Khách thử", "customer_phone": "0901234567", "shipping_address": {"full_address": "   "}, "payment_method": "cod"})
    assert response.status_code == 422
    assert any(issue["loc"][-1] == "shipping_address" for issue in response.json()["detail"])
