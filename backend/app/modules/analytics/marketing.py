"""Optional marketing tags. Never put credentials or customer fields into browser config."""
import os
import re
import time
from uuid import UUID

import httpx
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert

from app.core.database import AsyncSessionLocal
from app.core.config import get_settings
from app.models.commerce import Order, OrderItem
from app.models.operations import CommerceJob


def providers():
    active = get_settings().analytics_enabled and os.getenv("MARKETING_ENABLED") == "true"
    pixel = os.getenv("META_PIXEL_ID", "") if active else ""
    ga = os.getenv("GA4_MEASUREMENT_ID", "") if active else ""
    if not re.fullmatch(r"[0-9]{5,22}", pixel):
        pixel = ""
    return {"pixel": pixel, "ga4": ga if re.fullmatch(r"G-[A-Z0-9]{6,16}", ga) else "",
            "capi": bool(pixel and os.getenv("META_CAPI_TOKEN"))}


async def queue_purchase(session, request, order):
    cfg = providers()
    if not cfg["capi"] or request.headers.get("x-pethome-marketing") != "yes":
        return
    if any(request.headers.get(h) == "1" for h in ("dnt", "sec-gpc")):
        return
    agent = request.headers.get("user-agent", "")[:400]
    if not agent:
        return
    user = {"client_user_agent": agent}
    for cookie in ("_fbp", "_fbc"):
        value = request.cookies.get(cookie, "")
        if re.fullmatch(r"fb\.\d\.\d{10,14}\.[A-Za-z0-9_-]{1,250}", value):
            user[cookie[1:]] = value
    if len(user) == 1:
        return
    await session.execute(insert(CommerceJob).values(
        task="meta_purchase", business_key=f"meta_purchase:{order.id}",
        status="pending" if order.payment_method == "cod" else "awaiting_payment",
        payload={"order_id": str(order.id), "pixel":cfg["pixel"], "user":user,
                 "placed":int(time.time())}
    ).on_conflict_do_nothing(index_elements=["business_key"]))


async def release_purchase(session, order):
    if order.payment_method == "cod" or not providers()["capi"]:
        return
    if order.payment_status in ("paid", "overpaid") and order.status != "cancelled":
        await session.execute(update(CommerceJob).where(
            CommerceJob.business_key == f"meta_purchase:{order.id}",
            CommerceJob.status == "awaiting_payment").values(status="pending"))


async def meta_purchase(ctx, order_id, pixel, user, placed):
    cfg = providers()
    if not cfg["capi"] or cfg["pixel"] != pixel:
        return {"status":"disabled"}
    async with AsyncSessionLocal() as db:
        order = await db.get(Order, UUID(order_id))
        if not order or order.status in ("cancelled","returned") or order.payment_status=="refunded":
            return {"status":"cancelled"}
        if order.payment_method!="cod" and order.payment_status not in ("paid","overpaid"):
            return {"status":"unpaid"}
        ids = await db.scalars(select(OrderItem.variant_id).where(
            OrderItem.order_id==order.id, OrderItem.parent_item_id.is_(None)))
        event = {
            "action_source":"website", "event_name":"Purchase",
            "event_id":"ph-purchase-"+order_id, "event_source_url":get_settings().app_public_url.rstrip("/")+"/checkout",
            "event_time":placed if order.payment_method=="cod" else int(time.time()),
            "user_data":user, "custom_data":{"content_type":"product","currency":"VND",
                "value":order.total_amount,"content_ids":[str(i) for i in ids]},
        }
    async with httpx.AsyncClient(timeout=10) as client:
        result=await client.post(f"https://graph.facebook.com/v25.0/{pixel}/events",
            headers={"Authorization":"Bearer "+os.environ["META_CAPI_TOKEN"]},json={"data":[event]})
        result.raise_for_status()
        if result.json().get("events_received") != 1:
            raise RuntimeError("Meta event rejected")
    return {"status":"sent"}
