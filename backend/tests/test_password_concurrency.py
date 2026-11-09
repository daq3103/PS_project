"""Argon2 slots cover hash/verify, including work whose caller was cancelled."""
import asyncio
import base64
import threading
import time

import pytest
from argon2 import PasswordHasher
from fastapi import HTTPException

from app.core import security
from app.modules.community.upload_service import transform_image


@pytest.mark.asyncio
async def test_password_work_is_bounded_off_loop_even_after_cancellation(monkeypatch):
    active = peak = completed = 0
    lock = threading.Lock()
    release = threading.Event()
    started = threading.Event()

    class Hasher:
        def work(self):
            nonlocal active, peak, completed
            with lock:
                active += 1
                peak = max(peak, active)
                if active == security.PASSWORD_HASH_CONCURRENCY:
                    started.set()
            release.wait(3)
            time.sleep(.01)
            with lock:
                active -= 1
                completed += 1
            return True

        def hash(self, password):
            return self.work()

        def verify(self, encoded, password):
            return self.work()

    monkeypatch.setattr(security, "_ph", Hasher())
    tasks = [asyncio.create_task(security.hash_password_async("test")) for _ in range(6)]
    tasks += [asyncio.create_task(security.verify_password_async("encoded", "test")) for _ in range(6)]
    try:
        # These sleeps must run while password threads are blocked.
        for _ in range(100):
            if started.is_set():
                break
            await asyncio.sleep(.01)
        assert started.is_set()
        tasks[0].cancel()
        await asyncio.sleep(.05)
        assert peak == security.PASSWORD_HASH_CONCURRENCY
    finally:
        release.set()
        await asyncio.gather(*tasks, return_exceptions=True)
    assert peak == security.PASSWORD_HASH_CONCURRENCY
    assert completed == 12


@pytest.mark.asyncio
async def test_real_argon2_strength_and_verification():
    encoded = await security.hash_password_async("test-password")
    assert await security.verify_password_async(encoded, "test-password")
    assert not await security.verify_password_async(encoded, "wrong")
    assert not PasswordHasher().check_needs_rehash(encoded)


def test_broken_png_checksum_is_validation_error():
    raw = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=")
    with pytest.raises(HTTPException) as error:
        transform_image(raw, "image/png")
    assert error.value.status_code == 422
