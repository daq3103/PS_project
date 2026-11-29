"""Order notifications backed by the commerce outbox."""

import json
import logging
from datetime import UTC, datetime, timedelta
from html import escape
from urllib.request import Request, urlopen
from uuid import UUID

from sqlalchemy import String, cast, literal, select
from starlette.concurrency import run_in_threadpool

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.models.commerce import Order, OrderItem
from app.models.operations import CommerceJob
from app.modules.customer.password_reset import _deliver_email, order_email_provider
from app.modules.order.tracking import tracking_token
from app.worker.commerce_outbox import record_job

logger = logging.getLogger(__name__)
SHOP_CHANNELS = ("telegram", "email")
COD_WARNING_WINDOW = timedelta(hours=4)
STATUS_LABELS = {
    "confirmed": "Đơn hàng đã được xác nhận",
    "shipped": "Đơn hàng đang được giao",
    "delivered": "Đơn hàng đã giao thành công",
    "cancelled": "Đơn hàng đã bị hủy",
}


def reservation_duration_label(payment_method: str) -> str:
    return "24 giờ" if payment_method == "cod" else "15 phút"


def reservation_expiry_reason(payment_method: str) -> str:
    return f"Hệ thống tự hủy đơn vì đã hết thời hạn giữ hàng {reservation_duration_label(payment_method)}."


async def queue_cod_expiry_warnings(session, now: datetime) -> None:
    for channel in SHOP_CHANNELS:
        prefix = f"cod_expiry:{channel}:"
        queued = select(CommerceJob.id).where(
            CommerceJob.business_key == literal(f"notify_shop_order:{prefix}") + cast(Order.id, String)
        )
        ids = (await session.scalars(
            select(Order.id).where(
                Order.status == "pending",
                Order.payment_method == "cod",
                Order.payment_status.in_(("unpaid", "underpaid")),
                Order.reservation_expires_at > now,
                Order.reservation_expires_at <= now + COD_WARNING_WINDOW,
                ~queued.exists(),
            ).order_by(Order.reservation_expires_at, Order.id).limit(100)
        )).all()
        for order_id in ids:
            await record_job(
                session, "notify_shop_order", f"{prefix}{order_id}",
                {"order_id": str(order_id), "event": "cod_expiry", "channel": channel},
            )


async def send_order_confirmation_email(
    ctx: dict, order_id: str, delivery_key: str | None = None
) -> dict:
    return await _send_customer_email(
        order_id, "Shop đã nhận được đơn hàng", delivery_key or f"order-confirmation-{order_id}"
    )


async def send_order_status_email(
    ctx: dict, order_id: str, order_status: str, note: str | None = None
) -> dict:
    return await _send_customer_email(
        order_id, STATUS_LABELS[order_status], f"order-status-{order_id}-{order_status}", note
    )


async def _send_customer_email(
    order_id: str, title: str, delivery_key: str, note: str | None = None
) -> dict:
    print_lines: list[str] = []
    async with AsyncSessionLocal() as session:
        order = await session.get(Order, UUID(order_id))
        if order and hasattr(session, "scalars"):
            oi_rows = (
                await session.scalars(
                    select(OrderItem).where(
                        OrderItem.order_id == order.id,
                        OrderItem.print_text.is_not(None),
                    )
                )
            ).all()
            print_lines = [
                f"{oi.product_name_snapshot}: Nội dung in: {oi.print_text}"
                for oi in oi_rows
                if oi.print_text
            ]
    if not order or not order.customer_email:
        logger.info("Order email skipped: no recipient")
        return {"status": "not_requested"}
    provider = order_email_provider()
    if not provider:
        logger.info("Order email skipped: no mail provider configured")
        return {"status": "not_configured"}
    subject = f"{title} · {order.order_code}"
    body = f"{title}. Mã đơn {order.order_code}."
    if note:
        body += f" Lý do hủy: {note}"
    payload = {"subject": subject, "text": body, "html": f"<p>{escape(body)}</p>"}
    if print_lines:
        payload["text"] += "\n" + "\n".join(print_lines)
        payload["html"] += "<p>" + "<br>".join(map(escape, print_lines)) + "</p>"
    base = get_settings().app_public_url.strip().rstrip("/")
    if base:
        url = f"{base}/track-order#token={tracking_token(order.id)}"
        payload["text"] += f"\nTheo dõi đơn hàng (liên kết có hiệu lực 7 ngày): {url}"
        payload["html"] += f'<p><a href="{escape(url, quote=True)}">Theo dõi đơn hàng</a> (liên kết có hiệu lực 7 ngày).</p>'
    await _send_mail(order.customer_email, payload, provider, delivery_key)
    return {"status": "sent"}


async def notify_shop_order(ctx: dict, order_id: str, event: str, channel: str) -> dict:
    settings = get_settings()
    recipient = settings.shop_notify_email.strip()
    provider = order_email_provider() if channel == "email" else None
    if channel == "email" and not (recipient and provider):
        logger.info("Shop notification skipped: no recipient or mail provider configured")
        return {"status": "not_configured"}
    if channel == "telegram" and not (settings.telegram_bot_token.get_secret_value().strip() and settings.telegram_chat_id.strip()):
        logger.info("Shop notification skipped: Telegram is not configured")
        return {"status": "not_configured"}

    print_lines: list[str] = []
    async with AsyncSessionLocal() as session:
        order = await session.get(Order, UUID(order_id))
        if order and event == "new" and hasattr(session, "scalars"):
            oi_rows = (
                await session.scalars(
                    select(OrderItem).where(
                        OrderItem.order_id == order.id,
                        OrderItem.print_text.is_not(None),
                    )
                )
            ).all()
            print_lines = [
                f"Nội dung in ({oi.product_name_snapshot}): {oi.print_text}"
                for oi in oi_rows
                if oi.print_text
            ]
    if not order:
        return {"status": "not_requested"}

    deadline = order.reservation_expires_at
    now = datetime.now(UTC)
    if event == "cod_expiry":
        if (order.status != "pending" or order.payment_method != "cod"
                or order.payment_status not in ("unpaid", "underpaid") or not deadline or deadline <= now):
            return {"status": "not_applicable"}
        minutes_left = max(1, int((deadline - now).total_seconds() / 60))
        hours, minutes = divmod(minutes_left, 60)
        remaining = f"{hours} giờ {minutes} phút" if hours else f"{minutes} phút"
        title = f"Đơn COD sắp tự hủy · {order.order_code}"
        timing = f"Còn khoảng {remaining} để xác nhận."
    else:
        title = f"Đơn mới · {order.order_code}"
        timing = f"Thời hạn giữ hàng: {reservation_duration_label(order.payment_method)} từ lúc đặt."
    method = "COD" if order.payment_method == "cod" else "Chuyển khoản"
    total = f"{order.total_amount:,}".replace(",", ".")
    body = f"{title}\n{method} · {total} đ\n{order.customer_name} · {order.customer_phone}\n{timing}"
    if print_lines:
        body += "\n" + "\n".join(print_lines)
    if channel == "email":
        payload = {"subject": title, "text": body, "html": "<p>" + "<br>".join(map(escape, body.splitlines())) + "</p>"}
        await _send_mail(recipient, payload, provider, f"shop-order-{event}-{order_id}")
    else:
        await _send_telegram(settings, body)
    return {"status": "sent"}


def is_telegram_configured(settings=None) -> bool:
    s = settings or get_settings()
    return bool(s.telegram_bot_token.get_secret_value().strip() and s.telegram_chat_id.strip())


async def notify_adoption_application_telegram(
    ctx: dict | None, post_title: str, applicant_name: str
) -> dict:
    settings = get_settings()
    if not is_telegram_configured(settings):
        return {"status": "not_configured"}
    site = settings.app_public_url.strip().rstrip("/")
    message = (
        f"Hồ sơ nhận nuôi mới: {post_title} – {applicant_name}. Xem: {site}/admin/community/adoptions"
    )
    try:
        await _send_telegram(settings, message)
    except Exception as exc:
        logger.warning("Adoption Telegram notification failed: %s", type(exc).__name__)
        return {"status": "failed"}
    return {"status": "sent"}


async def _send_mail(email: str, payload: dict, provider: str, delivery_key: str) -> None:
    try:
        await _deliver_email(email, payload, provider=provider, delivery_key=delivery_key)
    except Exception:
        raise RuntimeError("Order email delivery failed") from None


async def _send_telegram(settings, message: str) -> None:
    try:
        await run_in_threadpool(
            _post_telegram, settings.telegram_bot_token.get_secret_value().strip(),
            settings.telegram_chat_id.strip(), message,
        )
    except Exception:
        raise RuntimeError("Telegram order notification failed") from None


def _post_telegram(token: str, chat_id: str, message: str) -> None:
    # Avoid HTTP client request logging because Telegram embeds the token in the URL.
    request = Request(
        f"https://api.telegram.org/bot{token}/sendMessage",
        data=json.dumps({"chat_id": chat_id, "text": message}).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urlopen(request, timeout=15) as response:
        if not json.load(response).get("ok"):
            raise RuntimeError("Telegram rejected the notification")
