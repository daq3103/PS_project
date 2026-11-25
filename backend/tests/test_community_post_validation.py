from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from starlette.requests import Request

from app.core import rate_limit
from app.modules.community import guards, router, schemas


def _base_create_payload(**overrides):
    data = {
        "post_type": "lost_pet",
        "title": "Tìm chó lạc ở Quận 1",
        "pet_type": "dog",
        "province_id": 1,
        "province_name": "TP. Hồ Chí Minh",
        "contact_phone": "0901234567",
    }
    data.update(overrides)
    return data


def _make_request(ip: str = "198.51.100.10") -> Request:
    return Request({"type": "http", "client": (ip, 1234), "headers": []})


class FakePipeline:
    def __init__(self, store: dict[str, int]):
        self._store = store
        self._ops: list[tuple[str, str]] = []

    def incr(self, key: str):
        self._ops.append(("incr", key))
        return self

    def expire(self, key: str, _seconds: int, nx: bool = False):
        self._ops.append(("expire", key))
        return self

    async def execute(self):
        results = []
        for op, key in self._ops:
            if op == "incr":
                self._store[key] = self._store.get(key, 0) + 1
                results.append(self._store[key])
            else:
                results.append(True)
        return results


class FakeRedis:
    def __init__(self):
        self.store: dict[str, int] = {}

    def pipeline(self):
        return FakePipeline(self.store)

    async def get(self, key: str) -> str | None:
        return str(self.store[key]) if key in self.store else None

    async def decr(self, key: str) -> int:
        self.store[key] = self.store.get(key, 0) - 1
        return self.store[key]

    async def delete(self, key: str) -> int:
        return 1 if self.store.pop(key, None) is not None else 0


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("0901234567", "0901234567"),
        ("090123456", "090123456"),
        ("+84901234567", "+84901234567"),
        ("+84 901-234.567", "+84901234567"),
        ("  090 123.456-7  ", "0901234567"),
        ("+84 - 901 - 234 - 567", "+84901234567"),
        ("+123456789012345", "+123456789012345"),
    ],
)
def test_contact_phone_normalizes_valid_inputs(raw, expected):
    created = schemas.CommunityPostCreateIn(**_base_create_payload(contact_phone=raw))
    assert created.contact_phone == expected

    updated = schemas.CommunityPostUpdateIn(version=0, contact_phone=raw)
    assert updated.contact_phone == expected


@pytest.mark.parametrize(
    "invalid",
    [
        "abcdefghij",
        "+84 abc-xyz!!",
        "12345678",
        "1234567890123456",
        "++84901234567",
        "090+1234567",
        "",
        "   ",
        "---",
    ],
)
def test_contact_phone_rejects_invalid_inputs(invalid):
    with pytest.raises(ValidationError) as create_exc:
        schemas.CommunityPostCreateIn(**_base_create_payload(contact_phone=invalid))
    assert "Số điện thoại không hợp lệ" in str(create_exc.value)

    with pytest.raises(ValidationError) as update_exc:
        schemas.CommunityPostUpdateIn(version=0, contact_phone=invalid)
    assert "Số điện thoại không hợp lệ" in str(update_exc.value)


@pytest.mark.parametrize(
    "raw,expected",
    [
        (None, None),
        ("", None),
        ("   ", None),
        ("0901234567", "0901234567"),
        ("+84 901.234-567", "+84901234567"),
    ],
)
def test_contact_zalo_allows_empty_and_normalizes(raw, expected):
    created = schemas.CommunityPostCreateIn(**_base_create_payload(contact_zalo=raw))
    assert created.contact_zalo == expected

    updated = schemas.CommunityPostUpdateIn(version=0, contact_zalo=raw)
    assert updated.contact_zalo == expected


@pytest.mark.parametrize("invalid", ["abcdefghij", "+84 abc-xyz!!", "12345", "---"])
def test_contact_zalo_rejects_invalid_inputs(invalid):
    with pytest.raises(ValidationError) as create_exc:
        schemas.CommunityPostCreateIn(**_base_create_payload(contact_zalo=invalid))
    assert "Số Zalo không hợp lệ" in str(create_exc.value)

    with pytest.raises(ValidationError) as update_exc:
        schemas.CommunityPostUpdateIn(version=0, contact_zalo=invalid)
    assert "Số Zalo không hợp lệ" in str(update_exc.value)


def test_update_omitted_or_null_contact_phone_preserves_contract():
    omitted = schemas.CommunityPostUpdateIn(version=1, title="Cập nhật tiêu đề")
    assert omitted.contact_phone is None
    assert "contact_phone" not in omitted.model_fields_set

    with pytest.raises(ValidationError) as exc:
        schemas.CommunityPostUpdateIn(version=1, contact_phone=None)
    assert "contact_phone không được để trống" in str(exc.value)


@pytest.mark.asyncio
async def test_release_decrements_user_and_ip_keys_never_below_zero(monkeypatch):
    fake_redis = FakeRedis()
    monkeypatch.setattr(rate_limit, "redis_cache", fake_redis)
    monkeypatch.setattr(
        rate_limit,
        "get_settings",
        lambda: SimpleNamespace(rate_limit_allowlist="", trusted_proxy_cidrs=""),
    )
    req = _make_request("198.51.100.25")
    user_id = uuid4()
    user_key = f"community:post:user:{user_id}"
    ip_key = "community:post:ip:198.51.100.25"

    # Releasing before any increment does not create negative keys.
    await guards.release(req, user_id, "post")
    assert fake_redis.store == {}

    await guards.limit(req, user_id, "post", 3)
    assert fake_redis.store[user_key] == 1
    assert fake_redis.store[ip_key] == 1

    await guards.release(req, user_id, "post")
    assert fake_redis.store[user_key] == 0
    assert fake_redis.store[ip_key] == 0

    # Extra release calls never drop below 0.
    await guards.release(req, user_id, "post")
    assert fake_redis.store[user_key] == 0
    assert fake_redis.store[ip_key] == 0


@pytest.mark.asyncio
async def test_release_respects_rate_limit_allowlist(monkeypatch):
    monkeypatch.setattr(
        rate_limit,
        "get_settings",
        lambda: SimpleNamespace(rate_limit_allowlist="10.253.247.2", trusted_proxy_cidrs=""),
    )
    releaser = AsyncMock()
    monkeypatch.setattr(guards, "release_rate_limit", releaser)

    await guards.release(_make_request("10.253.247.2"), uuid4(), "post")
    assert releaser.await_count == 0


@pytest.mark.asyncio
async def test_create_post_releases_quota_on_4xx_and_keeps_3_per_hour_limit(monkeypatch):
    fake_redis = FakeRedis()
    monkeypatch.setattr(rate_limit, "redis_cache", fake_redis)
    monkeypatch.setattr(
        rate_limit,
        "get_settings",
        lambda: SimpleNamespace(rate_limit_allowlist="", trusted_proxy_cidrs=""),
    )

    req = _make_request("198.51.100.42")
    user = SimpleNamespace(id=uuid4())
    session = SimpleNamespace(commit=AsyncMock())
    body = schemas.CommunityPostCreateIn(**_base_create_payload())

    # 3 failed attempts (422, 409, 403) must give back the quota and re-raise.
    for status_code, detail in [
        (422, "Khu vực không thuộc danh mục hỗ trợ"),
        (409, "Mã gửi lại đã được dùng với nội dung khác"),
        (403, "Loại tin không hợp lệ cho endpoint"),
    ]:
        monkeypatch.setattr(
            router.service,
            "create_post",
            AsyncMock(side_effect=HTTPException(status_code, detail)),
        )
        with pytest.raises(HTTPException) as caught:
            await router.create_post(
                body=body,
                request=req,
                idempotency_key="idem-key-12345",
                user=user,
                session=session,
            )
        assert caught.value.status_code == status_code

    assert fake_redis.store[f"community:post:user:{user.id}"] == 0
    assert fake_redis.store["community:post:ip:198.51.100.42"] == 0

    # User can still create 3 valid posts within the hour; 4th is rate-limited (429).
    sentinel_post = SimpleNamespace(id=uuid4())
    monkeypatch.setattr(router.service, "create_post", AsyncMock(return_value=sentinel_post))
    for i in range(3):
        res = await router.create_post(
            body=body,
            request=req,
            idempotency_key=f"idem-ok-{i}-12345",
            user=user,
            session=session,
        )
        assert res is sentinel_post

    with pytest.raises(HTTPException) as rate_exc:
        await router.create_post(
            body=body,
            request=req,
            idempotency_key="idem-ok-4-12345",
            user=user,
            session=session,
        )
    assert rate_exc.value.status_code == 429


@pytest.mark.asyncio
@pytest.mark.parametrize("status_code", [429, 500, 503])
async def test_create_post_does_not_release_on_429_or_5xx(monkeypatch, status_code):
    fake_redis = FakeRedis()
    monkeypatch.setattr(rate_limit, "redis_cache", fake_redis)
    monkeypatch.setattr(
        rate_limit,
        "get_settings",
        lambda: SimpleNamespace(rate_limit_allowlist="", trusted_proxy_cidrs=""),
    )
    req = _make_request("198.51.100.99")
    user = SimpleNamespace(id=uuid4())
    session = SimpleNamespace(commit=AsyncMock())
    body = schemas.CommunityPostCreateIn(**_base_create_payload())
    monkeypatch.setattr(
        router.service,
        "create_post",
        AsyncMock(side_effect=HTTPException(status_code, "upstream error")),
    )

    with pytest.raises(HTTPException) as caught:
        await router.create_post(
            body=body,
            request=req,
            idempotency_key="idem-err-12345",
            user=user,
            session=session,
        )
    assert caught.value.status_code == status_code
    assert fake_redis.store[f"community:post:user:{user.id}"] == 1
    assert fake_redis.store["community:post:ip:198.51.100.99"] == 1
