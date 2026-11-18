from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app.core import rate_limit
from app.modules.community import guards


def request(ip="10.253.247.2", forwarded=None, cloudflare=None):
    headers = [(b"x-forwarded-for", forwarded.encode())] if forwarded else []
    if cloudflare:
        headers.append((b"cf-connecting-ip", cloudflare.encode()))
    return Request({"type": "http", "client": (ip, 1234), "headers": headers})


@pytest.mark.parametrize("visitor", ["198.51.100.10", "198.51.100.11", "2001:db8::10"])
def test_client_ip_uses_normalized_proxy_ip_and_ignores_raw_cloudflare_header(monkeypatch, visitor):
    monkeypatch.setattr(
        rate_limit, "get_settings", lambda: SimpleNamespace(trusted_proxy_cidrs="172.18.0.0/16")
    )
    forged = "203.0.113.9"
    assert rate_limit.client_ip(request("172.18.0.5", visitor, forged)) == visitor
    assert rate_limit.client_ip(request("198.51.100.5", visitor, forged)) == "198.51.100.5"


@pytest.mark.parametrize(
    "value,expected",
    [
        ("", False),
        ("10.253.247.2", True),
        ("10.253.247.4", False),
        ("0.0.0.0/0", False),
        ("10.253.247.0/24", False),
        ("8.8.8.8", False),
        ("127.0.0.1", False),
        ("garbage", False),
    ],
)
def test_exact_private_only(monkeypatch, value, expected):
    monkeypatch.setattr(
        rate_limit,
        "get_settings",
        lambda: SimpleNamespace(rate_limit_allowlist=value, trusted_proxy_cidrs="172.18.0.0/16"),
    )
    assert rate_limit.rate_limit_allowlisted(request()) is expected
    assert not rate_limit.rate_limit_allowlisted(request("8.8.4.4", "10.253.247.2"))


@pytest.mark.asyncio
@pytest.mark.parametrize("value,calls", [("", 2), ("10.253.247.2", 0)])
async def test_community_default_keeps_both_limits(monkeypatch, value, calls):
    monkeypatch.setattr(
        rate_limit,
        "get_settings",
        lambda: SimpleNamespace(rate_limit_allowlist=value, trusted_proxy_cidrs="172.18.0.0/16"),
    )
    limiter = AsyncMock()
    monkeypatch.setattr(guards, "enforce_rate_limit", limiter)
    await guards.limit(request("172.18.0.5", "10.253.247.2"), "test", "post", 3)
    assert limiter.await_count == calls
    if calls:
        assert limiter.call_args.kwargs == {
            "key": "community:post:ip:10.253.247.2",
            "limit": 10,
            "window_seconds": 3600,
        }


@pytest.mark.asyncio
async def test_empty_allowlist_propagates_429(monkeypatch):
    monkeypatch.setattr(
        rate_limit,
        "get_settings",
        lambda: SimpleNamespace(rate_limit_allowlist="", trusted_proxy_cidrs="172.18.0.0/16"),
    )
    limiter = AsyncMock(side_effect=[None, HTTPException(429, "limited")])
    monkeypatch.setattr(guards, "enforce_rate_limit", limiter)
    with pytest.raises(HTTPException) as caught:
        await guards.limit(request(), "test", "post", 3)
    assert caught.value.status_code == 429
    assert limiter.await_count == 2
