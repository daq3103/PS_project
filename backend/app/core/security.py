"""Auth & crypto helpers (JWT/CSRF/Argon2 stubs for Week 1; full auth in Week 2/5)."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import secrets
from concurrent.futures import ThreadPoolExecutor
from threading import BoundedSemaphore
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.core.config import get_settings

# Per process: 4 workers x 2 hashes x 64 MiB = about 512 MiB Argon2 memory.
# Acquire inside the thread so cancellation cannot release a running hash's slot.
PASSWORD_HASH_CONCURRENCY = 2
_password_slots = BoundedSemaphore(PASSWORD_HASH_CONCURRENCY)
_password_executor = ThreadPoolExecutor(
    max_workers=PASSWORD_HASH_CONCURRENCY, thread_name_prefix="argon2"
)
_ph = PasswordHasher()
_settings = get_settings()


def hash_password(password: str) -> str:
    with _password_slots:
        return _ph.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        with _password_slots:
            return _ph.verify(password_hash, password)
    except VerifyMismatchError:
        return False


async def hash_password_async(password: str) -> str:
    return await asyncio.get_running_loop().run_in_executor(
        _password_executor, hash_password, password
    )


async def verify_password_async(password_hash: str, password: str) -> bool:
    return await asyncio.get_running_loop().run_in_executor(
        _password_executor, verify_password, password_hash, password
    )


def hash_token(token: str) -> str:
    """SHA-256 hex digest — store refresh token hashes only."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_access_token(*, subject: str, role: str, extra: dict[str, Any] | None = None) -> str:
    now = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": subject,
        "role": role,
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=_settings.jwt_access_ttl_minutes),
    }
    if extra:
        payload.update(extra)
    return jwt.encode(payload, _settings.jwt_secret, algorithm="HS256")


def decode_token(token: str) -> dict[str, Any]:
    return jwt.decode(token, _settings.jwt_secret, algorithms=["HS256"], leeway=_settings.jwt_clock_skew_seconds)


def new_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def new_csrf_token() -> str:
    return secrets.token_urlsafe(32)


def new_guest_token() -> str:
    """≥256-bit entropy guest cart token (Week 2)."""
    return secrets.token_urlsafe(32)


def verify_hmac_sha256(*, secret: bytes | str, body: bytes, signature_hex: str) -> bool:
    key = secret.encode("utf-8") if isinstance(secret, str) else secret
    expected = hmac.new(key, body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_hex)
