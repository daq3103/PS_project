"""Plain-Vietnamese, field-level messages for request validation errors (HTTP 422).

Response shape:
  {"detail": "Cân nặng (g): phải là số nguyên gam ...",
   "errors": [{"field": "variants.0.weight_grams", "label": "Biến thể 1 – Cân nặng (g)",
               "message": "phải là số nguyên gam ..."}]}
`detail` is always a single readable string so existing consumers keep working.
"""
from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

FIELD_LABELS: dict[str, str] = {
    # account / auth
    "email": "Email", "password": "Mật khẩu", "full_name": "Họ tên", "username": "Tên tài khoản",
    "phone": "Số điện thoại", "totp_code": "Mã xác thực", "token": "Mã xác thực", "code": "Mã",
    "id_token": "Tài khoản Google", "permissions": "Quyền nhân viên",
    # address / order
    "recipient_name": "Người nhận", "recipient_phone": "SĐT người nhận", "province_name": "Tỉnh / TP",
    "district_name": "Quận / Huyện", "ward_name": "Phường / Xã", "street_address": "Địa chỉ",
    "full_address": "Địa chỉ", "shipping_address": "Địa chỉ nhận hàng", "customer_name": "Họ tên",
    "customer_phone": "Số điện thoại", "customer_email": "Email", "customer_note": "Ghi chú",
    "payment_method": "Phương thức thanh toán", "promo_code": "Mã giảm giá", "is_default": "Địa chỉ mặc định",
    "province_id": "Tỉnh / TP", "district_id": "Quận / Huyện", "ward_code": "Phường / Xã",
    "qty": "Số lượng", "quantity": "Số lượng", "variant_id": "Mẫu sản phẩm", "items": "Danh sách mục",
    # catalog
    "name": "Tên", "slug": "Đường dẫn (slug)", "category_id": "Danh mục", "parent_id": "Danh mục cha",
    "brand": "Thương hiệu", "pet_type": "Loại thú cưng", "life_stage": "Độ tuổi", "has_expiry": "Có hạn sử dụng",
    "requires_print_text": "Cần nhập nội dung in", "print_text_max_length": "Số ký tự tối đa",
    "print_text": "Nội dung cần in", "combo_print_texts": "Nội dung cần in",
    "components": "Sản phẩm trong combo", "component_variant_id": "Biến thể thành phần",
    "short_description": "Mô tả ngắn", "description": "Mô tả", "seo_title": "Tiêu đề SEO",
    "seo_description": "Mô tả SEO", "status": "Trạng thái", "variants": "Biến thể", "video_url": "Link video",
    "sort_order": "Thứ tự", "is_active": "Đang bán", "show_in_nav": "Hiện trên menu",
    "background_image_key": "Ảnh nền danh mục", "sku": "Mã hàng (SKU)", "title": "Tiêu đề",
    "options": "Tùy chọn", "price": "Giá bán", "compare_at_price": "Giá gốc",
    "weight_grams": "Cân nặng (g)", "length_cm": "Chiều dài (cm)", "width_cm": "Chiều rộng (cm)",
    "height_cm": "Chiều cao (cm)", "low_stock_threshold": "Ngưỡng báo sắp hết hàng",
    "cached_available_qty": "Số lượng tồn", "nearest_expiry_date": "Hạn sử dụng gần nhất",
    "alt_text": "Mô tả ảnh", "r2_url": "Link ảnh", "storage_key": "Ảnh",
    "shipping_base_fee": "Phí ship cơ bản", "shipping_per_kg_fee": "Phí ship mỗi kg",
    # promotion / inventory / finance
    "discount_type": "Loại giảm giá", "discount_value": "Giá trị giảm", "min_order_subtotal": "Đơn tối thiểu",
    "max_discount_amount": "Giảm tối đa", "usage_limit": "Số lượt dùng tối đa",
    "usage_limit_per_user": "Số lượt mỗi khách", "starts_at": "Bắt đầu", "ends_at": "Kết thúc",
    "expires_at": "Ngày hết hạn", "lot_no": "Số lô", "lot_id": "Lô hàng", "unit_cost": "Giá nhập",
    "expiry_date": "Hạn sử dụng", "received_date": "Ngày nhập", "manufactured_date": "Ngày sản xuất", "qty_delta": "Số lượng điều chỉnh",
    "reason": "Lý do", "note": "Ghi chú", "amount": "Số tiền", "spent_on": "Ngày chi", "merchant": "Nơi mua",
    "category": "Nhóm", "date_from": "Từ ngày", "date_to": "Đến ngày", "tracking_code": "Mã vận đơn",
    "carrier_code": "Đơn vị vận chuyển", "package_count": "Số kiện", "total_weight_grams": "Tổng cân nặng (g)",
    "minimum_subtotal": "Tiền hàng tối thiểu (VNĐ)", "areas": "Khu vực miễn phí giao hàng",
    "districts": "Quận/huyện", "rule_id": "Mã quy tắc",
    "is_published": "Xuất bản", "product_summary": "Tóm tắt trên trang sản phẩm",
    # banners
    "slides": "Banner", "href": "Đường dẫn", "image_key": "Ảnh", "interval_seconds": "Thời gian chuyển ảnh (giây)",
    "enabled": "Bật", "label": "Tên hiển thị", "visible": "Hiển thị", "key": "Mã",
    # community / rescue
    "post_type": "Loại tin", "body": "Nội dung", "content": "Nội dung", "story": "Câu chuyện",
    "location_detail": "Địa điểm công khai", "private_location": "Địa điểm riêng", "public_area": "Khu vực công khai",
    "location": "Địa điểm", "contact_phone": "Điện thoại liên hệ", "contact_zalo": "Zalo",
    "contact_facebook": "Facebook", "contact_method": "Cách liên hệ", "private_contact": "Liên hệ riêng",
    "colors": "Màu lông", "pattern": "Hoa văn", "coat_length": "Độ dài lông", "sex": "Giới tính",
    "size": "Kích cỡ", "age_months": "Tuổi (tháng)", "image_upload_ids": "Ảnh tải lên",
    "event_at": "Thời gian", "observed_at": "Thời gian thấy", "found_at": "Thời gian tìm thấy",
    "occurred_at": "Thời gian xảy ra", "due_at": "Hạn xử lý", "species": "Loài", "breed": "Giống",
    "health": "Sức khỏe", "behavior": "Tính cách", "urgency": "Mức khẩn cấp", "summary": "Tóm tắt",
    "care_summary": "Tình trạng chăm sóc", "medical_summary": "Tình trạng sức khỏe",
    "applicant_name": "Họ tên người nhận nuôi", "applicant_phone": "SĐT người nhận nuôi",
    "applicant_address": "Địa chỉ người nhận nuôi", "living_condition": "Điều kiện sống",
    "requirements": "Yêu cầu", "instructions": "Hướng dẫn", "consent": "Đồng ý", "rights_confirmed": "Xác nhận quyền sử dụng ảnh",
    "donor_name": "Tên người ủng hộ", "anonymous": "Ẩn danh", "subject": "Chủ đề", "topic": "Chủ đề",
    "area": "Khu vực", "capacity": "Sức chứa", "available_from": "Có từ", "available_until": "Có đến",
    "turnstile_token": "Xác minh chống spam", "decision": "Quyết định", "version": "Phiên bản dữ liệu",
    "unit": "Đơn vị", "value": "Giá trị", "source_note": "Nguồn",
}

LIST_LABELS = {"variants": "Biến thể", "slides": "Banner", "items": "Mục", "images": "Ảnh", "colors": "Màu"}

# Field-specific wording for the cases users most often hit.
FIELD_OVERRIDES: dict[str, dict[str, str]] = {
    "weight_grams": {
        "int_parsing": "phải là số nguyên tính bằng gam, không dùng dấu phẩy (ví dụ 3,8 kg = 3800)",
        "int_from_float": "phải là số nguyên tính bằng gam (ví dụ 3,8 kg = 3800)",
        "greater_than": "phải là số nguyên gam lớn hơn 0 (ví dụ 3,8 kg = 3800)",
        "missing": "bắt buộc nhập, tính bằng gam (ví dụ 3,8 kg = 3800)",
    },
    "price": {"int_parsing": "phải là số nguyên (đồng), không dùng dấu chấm hay phẩy"},
    "compare_at_price": {"int_parsing": "phải là số nguyên (đồng), không dùng dấu chấm hay phẩy"},
}

_SKIP_LOC = {"body", "query", "path", "header", "cookie"}


def _fmt_num(value: Any) -> str:
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _translate(err: dict[str, Any], field: str | None) -> tuple[str, bool]:
    """Return (message, self_contained). self_contained messages already name their subject."""
    kind = err.get("type", "")
    ctx = err.get("ctx") or {}
    raw = str(err.get("msg", ""))
    if field and kind in FIELD_OVERRIDES.get(field, {}):
        return FIELD_OVERRIDES[field][kind], False
    if kind in ("value_error", "assertion_error"):
        text = raw.removeprefix("Value error, ").removeprefix("Assertion failed, ").strip()
        lowered = text.lower()
        if "email" in lowered and any(ch.isascii() and ch.isalpha() for ch in text) and not any("À" <= ch <= "ỹ" for ch in text):
            return "email không đúng định dạng (ví dụ ten@gmail.com)", False
        if any("À" <= ch <= "ỹ" for ch in text):
            return text, True
        return "giá trị không hợp lệ", False
    table: dict[str, str] = {
        "missing": "bắt buộc phải nhập",
        "int_parsing": "phải là số nguyên (không dùng dấu phẩy hoặc dấu chấm)",
        "int_parsing_size": "số quá lớn",
        "int_from_float": "phải là số nguyên",
        "int_type": "phải là số nguyên",
        "float_parsing": "phải là số",
        "float_type": "phải là số",
        "decimal_parsing": "phải là số",
        "decimal_type": "phải là số",
        "finite_number": "phải là số hợp lệ",
        "bool_parsing": "phải là đúng hoặc sai",
        "bool_type": "phải là đúng hoặc sai",
        "string_type": "phải là chữ",
        "string_pattern_mismatch": "không đúng định dạng",
        "uuid_parsing": "lựa chọn không hợp lệ, vui lòng chọn lại",
        "uuid_type": "lựa chọn không hợp lệ, vui lòng chọn lại",
        "uuid_version": "lựa chọn không hợp lệ, vui lòng chọn lại",
        "date_parsing": "ngày không đúng định dạng (năm-tháng-ngày)",
        "date_type": "ngày không đúng định dạng",
        "date_from_datetime_parsing": "ngày không đúng định dạng",
        "datetime_parsing": "ngày giờ không đúng định dạng",
        "datetime_type": "ngày giờ không đúng định dạng",
        "datetime_from_date_parsing": "ngày giờ không đúng định dạng",
        "time_parsing": "giờ không đúng định dạng",
        "timezone_aware": "ngày giờ cần có múi giờ",
        "url_parsing": "đường dẫn (URL) không hợp lệ",
        "url_scheme": "đường dẫn (URL) phải bắt đầu bằng http:// hoặc https://",
        "url_type": "đường dẫn (URL) không hợp lệ",
        "url_syntax_violation": "đường dẫn (URL) không hợp lệ",
        "dict_type": "dữ liệu không đúng cấu trúc",
        "list_type": "dữ liệu phải là danh sách",
        "model_type": "dữ liệu không đúng cấu trúc",
        "model_attributes_type": "dữ liệu không đúng cấu trúc",
        "extra_forbidden": "không được gửi thông tin này",
        "none_required": "không được nhập thông tin này",
        "json_invalid": "dữ liệu gửi lên không đúng định dạng",
        "json_type": "dữ liệu gửi lên không đúng định dạng",
        "bytes_type": "dữ liệu không hợp lệ",
        "missing_argument": "bắt buộc phải nhập",
    }
    if kind in table:
        return table[kind], False
    if kind == "greater_than":
        return f"phải lớn hơn {_fmt_num(ctx.get('gt'))}", False
    if kind == "greater_than_equal":
        return f"phải từ {_fmt_num(ctx.get('ge'))} trở lên", False
    if kind == "less_than":
        return f"phải nhỏ hơn {_fmt_num(ctx.get('lt'))}", False
    if kind == "less_than_equal":
        return f"không được lớn hơn {_fmt_num(ctx.get('le'))}", False
    if kind == "multiple_of":
        return f"phải chia hết cho {_fmt_num(ctx.get('multiple_of'))}", False
    if kind == "string_too_short":
        n = ctx.get("min_length", 1)
        return ("không được để trống" if n <= 1 else f"cần ít nhất {n} ký tự"), False
    if kind == "string_too_long":
        return f"tối đa {ctx.get('max_length')} ký tự", False
    if kind == "too_short":
        n = ctx.get("min_length", 1)
        return ("cần chọn hoặc nhập ít nhất 1 mục" if n <= 1 else f"cần ít nhất {n} mục"), False
    if kind == "too_long":
        return f"tối đa {ctx.get('max_length')} mục", False
    if kind in ("enum", "literal_error"):
        return "lựa chọn không hợp lệ, vui lòng chọn lại từ danh sách", False
    if kind == "value_error.email":
        return "email không đúng định dạng", False
    if any("À" <= ch <= "ỹ" for ch in raw):
        return raw, True
    return "giá trị không hợp lệ, vui lòng kiểm tra lại", False


def _describe(err: dict[str, Any]) -> dict[str, str]:
    loc = [part for part in err.get("loc", ()) if part not in _SKIP_LOC] if err.get("type") != "json_invalid" else []
    names = [str(part) for part in loc]
    field = ".".join(names)
    leaf = next((str(p) for p in reversed(loc) if isinstance(p, str)), None)
    message, self_contained = _translate(err, leaf)
    parts: list[str] = []
    for i, part in enumerate(loc):
        if isinstance(part, int):
            continue
        nxt = loc[i + 1] if i + 1 < len(loc) else None
        if isinstance(nxt, int):
            parts.append(f"{LIST_LABELS.get(part, FIELD_LABELS.get(part, part))} {nxt + 1}")
        elif part == leaf or part not in LIST_LABELS:
            parts.append(FIELD_LABELS.get(part, part.replace("_", " ")))
    label = " – ".join(dict.fromkeys(parts)) if parts else ""
    if self_contained or not label:
        text = message[:1].upper() + message[1:]
        row = next((f"{LIST_LABELS.get(p, FIELD_LABELS.get(p, p))} {loc[i + 1] + 1}" for i, p in enumerate(loc[:-1])
                    if isinstance(p, str) and isinstance(loc[i + 1], int)), "")
        if row and self_contained:
            text = f"{row}: {text}"
    else:
        text = f"{label}: {message}"
    return {"field": field, "label": label, "message": message, "text": text}


def build_validation_payload(errors: list[dict[str, Any]]) -> dict[str, Any]:
    items = [_describe(e) for e in errors]
    seen: set[str] = set()
    unique = []
    for item in items:
        if item["text"] not in seen:
            seen.add(item["text"])
            unique.append(item)
    if not unique:
        return {"detail": "Thông tin gửi lên chưa hợp lệ. Vui lòng kiểm tra lại.", "errors": []}
    detail = unique[0]["text"]
    if len(unique) > 1:
        detail += f" (và còn {len(unique) - 1} mục khác cần sửa)"
    return {
        "detail": detail,
        "errors": [{"field": i["field"], "label": i["label"], "message": i["message"]} for i in unique],
    }


_DEFAULT_ENGLISH = {
    404: "Không tìm thấy thông tin bạn yêu cầu.",
    405: "Thao tác này không được hỗ trợ.",
}


def install_validation_handlers(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def _validation_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
        return JSONResponse(status_code=422, content=build_validation_payload(list(exc.errors())))

    @app.exception_handler(StarletteHTTPException)
    async def _http_handler(request: Request, exc: StarletteHTTPException):
        if exc.status_code in _DEFAULT_ENGLISH and exc.detail in ("Not Found", "Method Not Allowed"):
            return JSONResponse(
                status_code=exc.status_code, content={"detail": _DEFAULT_ENGLISH[exc.status_code]}, headers=exc.headers
            )
        return await http_exception_handler(request, exc)
