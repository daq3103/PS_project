"""Recover missed payOS receipts using authenticated, signed provider responses."""

import argparse
import asyncio
import json
import re

from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.models.commerce import Order
from app.models.fulfillment import Payment, WebhookEvent
from app.modules.payment.payos import PayOSProvider
from app.modules.payment.settlement import apply_receipt


def verified_transactions(data: dict, order, payment) -> list[dict]:
    """Validate the complete signed snapshot before persisting any receipt."""
    reference = int(order.order_code, 36)
    if (type(data.get("orderCode")) is not int or data["orderCode"] != reference
            or type(data.get("amount")) is not int or data["amount"] != payment.expected_amount
            or data["amount"] != order.total_amount or data.get("id") != payment.external_transaction_id
            or data.get("currency", "VND") != "VND"):
        raise ValueError("payos_snapshot_mismatch")
    paid, transactions = data.get("amountPaid"), data.get("transactions")
    if type(paid) is not int or paid < 0 or not isinstance(transactions, list):
        raise ValueError("payos_invalid_transactions")
    references = set()
    for transaction in transactions:
        if not isinstance(transaction, dict):
            raise ValueError("payos_invalid_receipt")
        receipt = transaction.get("reference")
        if (not isinstance(receipt, str) or not 1 <= len(receipt) <= 150 or receipt in references
                or type(transaction.get("amount")) is not int or transaction["amount"] <= 0):
            raise ValueError("payos_invalid_receipt")
        references.add(receipt)
    if sum(transaction["amount"] for transaction in transactions) != paid:
        raise ValueError("payos_receipt_total_mismatch")
    if data.get("status") == "PAID" and paid < payment.expected_amount:
        raise ValueError("payos_paid_amount_mismatch")
    return transactions


async def reconcile_payos_order(db, order_id) -> dict:
    from app.modules.payment.router import save_event

    order = await db.get(Order, order_id)
    payment = await db.scalar(select(Payment).where(
        Payment.order_id == order_id, Payment.provider == "payos", Payment.transaction_type == "charge",
    ).order_by(Payment.created_at.desc()).limit(1))
    if not order or not payment or not payment.external_transaction_id:
        return {"status": "payment_not_ready", "applied": 0}
    # Release the read transaction before waiting for the provider's HTTPS response.
    await db.commit()
    data = await PayOSProvider().request("GET", f"/v2/payment-requests/{int(order.order_code, 36)}")
    transactions = verified_transactions(data, order, payment)
    applied = 0
    for transaction in transactions:
        reference, amount = transaction["reference"], transaction["amount"]
        payload = {"reference": reference, "amount": amount, "orderCode": data["orderCode"], "currency": "VND"}
        event_id = await save_event(db, "payos", reference, payload)
        if not event_id:
            event = await db.scalar(select(WebhookEvent).where(
                WebhookEvent.provider == "payos", WebhookEvent.external_event_id == reference,
            ).with_for_update())
            if not event or any((event.payload or {}).get(key) != payload[key] for key in payload):
                raise ValueError("payos_existing_receipt_mismatch")
            if event.process_status == "processed":
                await db.commit()
                continue
            if event.process_status != "failed" or event.error_message != "payment_not_found":
                raise ValueError("payos_receipt_needs_review")
            event.process_status, event.error_message = "processed", None
        await apply_receipt(db, payment.id, amount)
        # Each receipt is atomic and shares the webhook's reference-first lock order.
        await db.commit()
        applied += 1
    await db.refresh(order)
    return {"status": "reconciled", "order_code": order.order_code, "provider_status": data.get("status"),
            "payment_status": order.payment_status, "order_status": order.status, "applied": applied}


async def reconcile_from_cli(order_code: str) -> dict:
    async with AsyncSessionLocal() as db:
        order_id = await db.scalar(select(Order.id).where(Order.order_code == order_code))
        if order_id is None:
            return {"status": "order_not_found"}
        return await reconcile_payos_order(db, order_id)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Reconcile one shop order against verified payOS receipts")
    parser.add_argument("order_code")
    code = parser.parse_args().order_code.strip().upper()
    if not re.fullmatch(r"[A-Z0-9]{10}", code):
        parser.error("Expected a ten-character order code")
    try:
        print(json.dumps(asyncio.run(reconcile_from_cli(code)), ensure_ascii=True))
    except Exception as exc:
        print(json.dumps({"status": "failed", "error_type": type(exc).__name__}))
        raise SystemExit(1) from None
