"""Accept free-form delivery addresses; detail is encouraged, not required."""


def delivery_address_error(value: str) -> str:
    text = value.strip()
    if not text:
        return "Vui lòng nhập địa chỉ nhận hàng."
    if len(text) > 255:
        return "Địa chỉ tối đa 255 ký tự."
    return ""
