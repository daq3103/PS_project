import io
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from PIL import Image
from pydantic import ValidationError

from app.core.database import get_db
from app.core.deps import require_staff_user
from app.core.revalidation import table_tags
from app.modules.catalog import banners


def slide(**changes):
    return {"id": str(uuid4()), "image_key": f"home-banners/{uuid4().hex}.jpg", "alt_text": "Ưu đãi cuối năm", "href": "/shop", "is_active": True, **changes}


@pytest.mark.parametrize("href", ["javascript:alert(1)", "//other.example", "/\\other.example", "http://example.com", "https://user:password@example.com", "/shop\n"])
def test_banner_link_does_not_allow_unsafe_schemes_or_host_override(href):
    # Trimmed trailing whitespace is safe, but control characters within a URL are not.
    if href == "/shop\n":
        href = "/shop\nunsafe"
    with pytest.raises(ValidationError):
        banners.BannerSlide(**slide(href=href))


@pytest.mark.parametrize("interval", [0, 1, 61])
def test_banner_interval_is_bounded(interval):
    with pytest.raises(ValidationError):
        banners.BannerSettings(interval_seconds=interval)


def test_enabled_carousel_needs_an_active_slide_and_unique_ids():
    with pytest.raises(ValidationError):
        banners.BannerSettings(enabled=True)
    one = slide()
    with pytest.raises(ValidationError):
        banners.BannerSettings(slides=[one, one])
    assert banners.BannerSettings(enabled=True, slides=[one], interval_seconds=7).interval_seconds == 7
    assert table_tags("home_banner_settings") == {"home-banners"}


def app_fixture(monkeypatch, role="owner", permissions=None, row=None):
    app = FastAPI()
    app.include_router(banners.router)
    db = SimpleNamespace(get=AsyncMock(return_value=row), execute=AsyncMock(), commit=AsyncMock())
    user = SimpleNamespace(id=uuid4(), role=role, staff_permissions=permissions or ["customer_support"])
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_staff_user] = lambda: user
    monkeypatch.setattr(banners, "public_url", lambda key: "https://media.example.com/" + key)
    return app, db


@pytest.mark.asyncio
async def test_public_homepage_only_gets_enabled_active_slides_in_saved_order(monkeypatch):
    first, hidden, last = slide(), slide(is_active=False), slide()
    row = SimpleNamespace(enabled=True, interval_seconds=9, slides=[first, hidden, last])
    app, _ = app_fixture(monkeypatch, row=row)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        response = await client.get("/api/v1/home-banners")
        assert response.status_code == 200
        assert [item["id"] for item in response.json()["slides"]] == [first["id"], last["id"]]
        row.enabled = False
        assert (await client.get("/api/v1/home-banners")).json()["slides"] == []


@pytest.mark.asyncio
async def test_warehouse_staff_can_save_banners_but_cskh_cannot(monkeypatch):
    row = SimpleNamespace(enabled=True, interval_seconds=8, slides=[slide()])
    app, db = app_fixture(monkeypatch, row=row)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        response = await client.put("/api/v1/admin/home-banners", json={"enabled": True, "interval_seconds": 8, "slides": row.slides})
        assert response.status_code == 200 and response.json()["interval_seconds"] == 8
        assert (await client.get("/api/v1/admin/home-banners")).headers["cache-control"] == "private, no-store"
        db.commit.assert_awaited_once()
    app, db = app_fixture(monkeypatch, role="warehouse_staff", permissions=["warehouse"], row=row)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.put("/api/v1/admin/home-banners", json={"enabled": True, "interval_seconds": 8, "slides": row.slides})).status_code == 200
    app, db = app_fixture(monkeypatch, role="cskh_staff", permissions=["customer_support"], row=row)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.get("/api/v1/admin/home-banners")).status_code == 403
        assert (await client.put("/api/v1/admin/home-banners", json={"enabled": False})).status_code == 403
        assert (await client.post("/api/v1/admin/home-banners/images", files={"file": ("banner.jpg", b"fake", "image/jpeg")})).status_code == 403
    db.execute.assert_not_awaited()


@pytest.mark.asyncio
async def test_banner_upload_normalizes_image_before_public_storage(monkeypatch):
    app, _ = app_fixture(monkeypatch)
    storage = SimpleNamespace(put=Mock())
    monkeypatch.setattr(banners, "banner_storage", lambda: storage)
    monkeypatch.setattr(banners, "enforce_rate_limit", AsyncMock())
    image = io.BytesIO()
    Image.new("RGB", (1600, 600), "green").save(image, "PNG")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        response = await client.post("/api/v1/admin/home-banners/images", files={"file": ("banner.png", image.getvalue(), "image/png")})
        assert response.status_code == 201
        assert response.json()["image_key"].startswith("home-banners/")
        assert Image.open(io.BytesIO(storage.put.call_args.args[1])).format == "JPEG"
        assert storage.put.call_args.kwargs == {"public": True}
        assert (await client.post("/api/v1/admin/home-banners/images", files={"file": ("bad.svg", b"<svg/>", "image/svg+xml")})).status_code == 422
        assert (await client.post("/api/v1/admin/home-banners/images", files={"file": ("bad.jpg", b"invalid", "image/jpeg")})).status_code == 422
    assert storage.put.call_count == 1
