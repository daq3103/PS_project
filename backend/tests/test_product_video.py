from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI
from moto import mock_aws
from pydantic import SecretStr

from app.core.database import get_db
from app.core.deps import require_staff_user
from app.models.catalog import Product
from app.modules.catalog import router as catalog_router
from app.modules.catalog import video

MP4 = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom" + b"video-test-data"


@pytest.fixture
def setup(monkeypatch):
    with mock_aws():
        settings = SimpleNamespace(
            s3_endpoint_url="", r2_account_id="", s3_access_key_id="testing",
            s3_secret_access_key=SecretStr("testing"), s3_bucket_public="video-public",
            s3_bucket_private="", public_media_base_url="https://media.example.com",
        )
        # Use moto's AWS endpoint while retaining a configured upload endpoint check.
        monkeypatch.setattr(video, "get_settings", lambda: settings)
        storage = video.S3Storage(settings, public_only=True)
        storage.client.create_bucket(Bucket="video-public")
        monkeypatch.setattr(video, "video_storage", lambda: storage)
        monkeypatch.setattr(video, "enforce_rate_limit", AsyncMock())
        user = SimpleNamespace(id=uuid4(), role="warehouse_staff", staff_permissions=["warehouse"])
        product = Product(id=uuid4(), video_storage_key=None)
        monkeypatch.setattr(video.service, "get_product", AsyncMock(return_value=product))
        pending = []
        db = SimpleNamespace(
            scalar=AsyncMock(), execute=AsyncMock(), flush=AsyncMock(), commit=AsyncMock(),
            rollback=AsyncMock(), delete=AsyncMock(), add=lambda row: pending.append(row),
        )
        async def flush():
            for row in pending:
                if row.id is None:
                    row.id = uuid4()
        db.flush.side_effect = flush
        app = FastAPI()
        app.include_router(catalog_router.router)
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[require_staff_user] = lambda: user
        yield SimpleNamespace(settings=settings, storage=storage, product=product, db=db,
                              user=user, pending=pending, app=app)


async def start(client, state, size=len(MP4)):
    response = await client.post(f"/api/v1/admin/products/{state.product.id}/video/uploads",
                                 json={"size_bytes": size, "content_type": "video/mp4"})
    assert response.status_code == 201, response.text
    return state.pending[-1], response.json()


def put(state, key, body=MP4, mime="video/mp4"):
    state.storage.client.put_object(Bucket="video-public", Key=key, Body=body, ContentType=mime)


def keys(state):
    return {obj["Key"] for obj in state.storage.client.list_objects_v2(Bucket="video-public").get("Contents", [])}


@pytest.mark.asyncio
async def test_direct_upload_publish_replace_and_delete(setup):
    s = setup
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=s.app), base_url="http://test") as client:
        upload, ticket = await start(client, s)
        assert upload.user_id == s.user.id and upload.product_id == s.product.id
        query = parse_qs(urlsplit(ticket["upload_url"]).query)
        assert "content-length" in query["X-Amz-SignedHeaders"][0]
        assert "content-type" in query["X-Amz-SignedHeaders"][0]
        assert ticket["expires_in"] == 1800
        assert s.product.video_storage_key is None
        put(s, upload.storage_key)
        put(s, "product-videos/old.mp4")
        s.product.video_storage_key = "product-videos/old.mp4"
        s.db.scalar.side_effect = [s.product, upload]
        response = await client.post(f"/api/v1/admin/products/{s.product.id}/video/uploads/{upload.id}/complete")
        assert response.status_code == 200, response.text
        final = s.product.video_storage_key
        assert final.startswith("product-videos/") and final != upload.storage_key
        assert response.json()["video_url"] == "https://media.example.com/" + final
        assert keys(s) == {final}
        info = s.storage.client.head_object(Bucket="video-public", Key=final)
        assert info["ContentType"] == "video/mp4"
        assert info["CacheControl"] == "public, max-age=3600"
        assert s.storage.client.get_object(Bucket="video-public", Key=final)["Body"].read() == MP4
        s.db.scalar.side_effect = [s.product]
        assert (await client.delete(f"/api/v1/admin/products/{s.product.id}/video")).status_code == 204
        assert s.product.video_storage_key is None
        assert keys(s) == set()


@pytest.mark.asyncio
async def test_upload_limits_and_expired_or_foreign_tickets(setup):
    s = setup
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=s.app), base_url="http://test") as client:
        path = f"/api/v1/admin/products/{s.product.id}/video/uploads"
        for body in ({"size_bytes": 100_000_001, "content_type": "video/mp4"},
                     {"size_bytes": 0, "content_type": "video/mp4"},
                     {"size_bytes": 10, "content_type": "text/html"}):
            assert (await client.post(path, json=body)).status_code == 422
        assert not s.pending
        upload, _ = await start(client, s, 100_000_000)
        upload.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        for pending in (None, upload):
            s.db.scalar.side_effect = [s.product, pending]
            response = await client.post(path + f"/{upload.id}/complete")
            assert response.status_code == 422
        assert s.product.video_storage_key is None
        s.db.delete.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize("body,mime", [(b"bad-file", "video/mp4"), (MP4, "text/html"), (MP4 + b"extra", "video/mp4")])
async def test_reject_invalid_uploaded_objects_without_replacing_previous(setup, body, mime):
    s = setup
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=s.app), base_url="http://test") as client:
        upload, _ = await start(client, s)
        put(s, upload.storage_key, body, mime)
        put(s, "product-videos/old.mp4")
        s.product.video_storage_key = "product-videos/old.mp4"
        s.db.scalar.side_effect = [s.product, upload]
        response = await client.post(f"/api/v1/admin/products/{s.product.id}/video/uploads/{upload.id}/complete")
        assert response.status_code == 422
        assert s.product.video_storage_key == "product-videos/old.mp4"
        assert keys(s) == {"product-videos/old.mp4"}


@pytest.mark.asyncio
async def test_failed_database_commit_cleans_new_copy_but_keeps_previous(setup):
    s = setup
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=s.app), base_url="http://test") as client:
        upload, _ = await start(client, s)
        put(s, upload.storage_key)
        put(s, "product-videos/old.mp4")
        s.product.video_storage_key = "product-videos/old.mp4"
        s.db.scalar.side_effect = [s.product, upload]
        s.db.commit.side_effect = RuntimeError("database failure")
        with pytest.raises(RuntimeError, match="database failure"):
            await client.post(f"/api/v1/admin/products/{s.product.id}/video/uploads/{upload.id}/complete")
        s.db.rollback.assert_awaited_once()
        assert keys(s) == {upload.storage_key, "product-videos/old.mp4"}


@pytest.mark.asyncio
async def test_video_endpoints_require_authenticated_manager(setup):
    s = setup
    s.app.dependency_overrides.pop(require_staff_user)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=s.app), base_url="http://test") as client:
        base = f"/api/v1/admin/products/{s.product.id}/video"
        for method, path, kwargs in (("GET", base, {}), ("DELETE", base, {}),
                                    ("POST", base + "/uploads", {"json": {"size_bytes": len(MP4), "content_type": "video/mp4"}}),
                                    ("POST", base + f"/uploads/{uuid4()}/complete", {})):
            assert (await client.request(method, path, **kwargs)).status_code == 401


def test_signature_rejects_non_mp4():
    assert video.is_mp4(MP4)
    assert not video.is_mp4(b"<script>alert(1)</script>")
    assert not video.is_mp4(b"\x00\x00\x00\x18ftypheic" + b"0" * 16)


def test_video_paths_use_catalog_prefix_once():
    app = FastAPI()
    app.include_router(catalog_router.router)
    paths = app.openapi()["paths"]
    assert "/api/v1/admin/products/{product_id}/video" in paths
    assert "/api/v1/admin/products/{product_id}/video/uploads" in paths
    assert "/api/v1/admin/products/{product_id}/video/uploads/{upload_id}/complete" in paths
    assert not any("/api/v1/api/v1/" in path for path in paths)
