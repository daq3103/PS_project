"""Render the QR payload received in payOS's verified response, without external image services."""
import base64
from io import BytesIO


def payment_qr_image(payload: str) -> str:
    if not isinstance(payload, str) or not payload.startswith("000201") or not payload.isascii() or len(payload) > 2048:
        raise ValueError("Invalid payOS QR payload")

    import qrcode

    image = qrcode.make(payload, box_size=6, border=4)
    output = BytesIO()
    image.save(output, format="PNG")
    return "data:image/png;base64," + base64.b64encode(output.getvalue()).decode("ascii")
