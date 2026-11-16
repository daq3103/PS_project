from app.core.validation_errors import build_validation_payload


def err(kind, loc, msg="", ctx=None):
    return {"type": kind, "loc": ("body", *loc), "msg": msg, "ctx": ctx or {}}


def test_weight_decimal_gets_gram_hint():
    payload = build_validation_payload([err("int_from_float", ("variants", 0, "weight_grams"))])
    assert payload["detail"].startswith("Biến thể 1 – Cân nặng (g): ")
    assert "3800" in payload["detail"]
    assert payload["errors"][0]["field"] == "variants.0.weight_grams"


def test_custom_vietnamese_value_error_is_kept():
    payload = build_validation_payload([err("value_error", ("compare_at_price",), "Value error, Giá gốc phải cao hơn.")])
    assert payload["detail"] == "Giá gốc phải cao hơn."


def test_missing_and_extra_count():
    payload = build_validation_payload([err("missing", ("name",)), err("string_too_short", ("slug",), ctx={"min_length": 1})])
    assert payload["detail"] == "Tên: bắt buộc phải nhập (và còn 1 mục khác cần sửa)"
    assert [e["field"] for e in payload["errors"]] == ["name", "slug"]
