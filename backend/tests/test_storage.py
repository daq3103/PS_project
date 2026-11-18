import io
from types import SimpleNamespace

import boto3
import pytest
from moto import mock_aws
from PIL import Image
from pydantic import SecretStr

from app.core.storage import LocalStorage, S3Storage, public_url
from app.modules.community.upload_service import transform_image


def test_local_roundtrip_and_path_escape(tmp_path):
    storage = LocalStorage(tmp_path)
    storage.put("products/test.jpg", b"image", public=True)
    assert storage.get("products/test.jpg", public=True) == b"image"
    for key in ("../secret", "/secret", "a/../secret", "a\\secret", "a//b"):
        with pytest.raises(ValueError):
            storage.get(key)
    (tmp_path / "link").symlink_to(tmp_path.parent, target_is_directory=True)
    with pytest.raises(ValueError):
        storage.get("link/secret")
    storage.delete("products/test.jpg", public=True)
    with pytest.raises(FileNotFoundError):
        storage.get("products/test.jpg", public=True)


@mock_aws
def test_s3_private_isolation_cache_and_roundtrip():
    settings = SimpleNamespace(s3_endpoint_url="", r2_account_id="", s3_access_key_id="testing",
        s3_secret_access_key=SecretStr("testing"), s3_bucket_public="media-public", s3_bucket_private="media-private")
    client = boto3.client("s3", region_name="us-east-1", aws_access_key_id="testing", aws_secret_access_key="testing")
    for bucket in (settings.s3_bucket_public, settings.s3_bucket_private):
        client.create_bucket(Bucket=bucket)
    storage = S3Storage(settings)
    storage.put("products/a.jpg", b"public", public=True)
    storage.put("private.jpg", b"private")
    assert storage.get("private.jpg") == b"private"
    assert storage.get("products/a.jpg", public=True) == b"public"
    with pytest.raises(FileNotFoundError):
        storage.get("private.jpg", public=True)
    assert client.head_object(Bucket="media-public", Key="products/a.jpg")["CacheControl"].endswith("immutable")
    assert client.head_object(Bucket="media-private", Key="private.jpg")["CacheControl"] == "private, no-store"
    storage.delete("private.jpg")
    with pytest.raises(FileNotFoundError):
        storage.get("private.jpg")
    settings.s3_bucket_private = settings.s3_bucket_public
    with pytest.raises(ValueError):
        S3Storage(settings)


def test_url_and_sanitized_pixels(monkeypatch):
    from app.core import storage
    monkeypatch.setattr(storage, "get_settings", lambda: SimpleNamespace(storage_backend="s3", public_media_base_url="https://anh.example/"))
    assert public_url("products/a.jpg") == "https://anh.example/products/a.jpg"
    monkeypatch.setattr(storage, "get_settings", lambda: SimpleNamespace(storage_backend="local"))
    assert public_url("products/a.jpg") == "/api/proxy/api/v1/media/products/a.jpg"
    raw = io.BytesIO()
    Image.new("RGB", (2000, 1000)).save(raw, "PNG", comment="private metadata")
    data, width, height = transform_image(raw.getvalue(), "image/png")
    assert (width, height) == (1600, 800)
    assert Image.open(io.BytesIO(data)).format == "JPEG"
    assert b"private metadata" not in data


@pytest.mark.asyncio
async def test_product_upload_api_local_and_invalid_images(tmp_path, monkeypatch):
    """Exercise multipart HTTP, real pixel processing/storage and authenticated media API."""
    from datetime import UTC, datetime
    from unittest.mock import AsyncMock
    from uuid import uuid4

    import httpx
    from fastapi import FastAPI

    from app.core import config, rate_limit, storage
    from app.core.database import get_db
    from app.core.deps import require_warehouse_or_owner
    from app.modules.catalog import router as catalog

    settings = SimpleNamespace(storage_backend="local", community_upload_dir=str(tmp_path),
                               max_community_upload_bytes=1024 * 1024)
    monkeypatch.setattr(config, "get_settings", lambda: settings)
    monkeypatch.setattr(storage, "get_settings", lambda: settings)
    monkeypatch.setattr(rate_limit, "enforce_rate_limit", AsyncMock())
    monkeypatch.setattr(catalog.service, "get_product", AsyncMock(return_value=SimpleNamespace(images=[])))
    saved = []

    class Session:
        scalar = AsyncMock(return_value=None)
        commit = AsyncMock()
        async def flush(self):
            saved[-1].id = uuid4()
            saved[-1].created_at = datetime.now(UTC)
        def add(self, image):
            saved.append(image)

    db = Session()
    app = FastAPI()
    app.include_router(catalog.router)
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[require_warehouse_or_owner] = lambda: SimpleNamespace(id=uuid4())
    raw = io.BytesIO()
    Image.new("RGB", (32, 32), "green").save(raw, "PNG")
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        product = str(uuid4())
        response = await client.post(f"/api/v1/admin/products/{product}/images/upload",
                                    files={"file": ("codex_test_image.png", raw.getvalue(), "image/png")})
        assert response.status_code == 201, response.text
        result = response.json()
        assert result["storage_key"].startswith("products/")
        assert saved[0].legacy_url is None
        assert "codex_test_" not in result["storage_key"]
        db.scalar.return_value = saved[0].id
        image = await client.get(result["r2_url"].removeprefix("/api/proxy"))
        assert image.status_code == 200
        assert Image.open(io.BytesIO(image.content)).format == "JPEG"
        assert "immutable" in image.headers["cache-control"]
        for content, mime, status in [(b"bad", "image/png", 422), (b"bad", "image/svg+xml", 422),
                                      (b"x" * (1024 * 1024 + 1), "image/jpeg", 413)]:
            rejected = await client.post(f"/api/v1/admin/products/{product}/images/upload",
                                        files={"file": ("codex_test_bad", content, mime)})
            assert rejected.status_code == status
        assert len(saved) == 1
        storage.get_storage().delete(result["storage_key"], public=True)
        assert not list(tmp_path.rglob("*.jpg"))


@pytest.mark.asyncio
async def test_previously_published_fund_evidence_is_private():
    from unittest.mock import AsyncMock
    from uuid import uuid4

    from fastapi import HTTPException

    from app.modules.rescue.asset_router import public_image, publish

    row = SimpleNamespace(public=True, publication_allowed=True, deleted_at=None, resource_kind="fund")
    db = SimpleNamespace(get=AsyncMock(return_value=row), scalar=AsyncMock(return_value=row))
    with pytest.raises(HTTPException) as denied:
        await public_image(uuid4(), db)
    assert denied.value.status_code == 404
    with pytest.raises(HTTPException) as denied:
        await publish(uuid4(), True, SimpleNamespace(), db)
    assert denied.value.status_code == 422


def test_legacy_url_and_managed_key(monkeypatch):
    from app.core import storage
    from app.models.catalog import ProductImage

    monkeypatch.setattr(storage, "get_settings", lambda: SimpleNamespace(storage_backend="s3", public_media_base_url="https://anh.example"))
    old = ProductImage(legacy_url="https://old.example/photo.jpg")
    new = ProductImage(storage_key="products/a.jpg")
    assert old.r2_url == "https://old.example/photo.jpg"
    assert new.r2_url == "https://anh.example/products/a.jpg"
    assert new.legacy_url is None


def test_transfer_dry_run_roundtrip_and_conflicts(tmp_path):
    import importlib.util
    from pathlib import Path

    spec = importlib.util.spec_from_file_location("transfer_media", Path(__file__).parents[1] / "scripts/transfer_media.py")
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    source = LocalStorage(tmp_path / "source")
    target = LocalStorage(tmp_path / "target")
    key = "products/codex_test_transfer.jpg"
    source.put(key, b"image", public=True)
    script.copy_objects(source, None, {(key, True)}, False)
    assert not target.root.exists()
    script.copy_objects(source, target, {(key, True)}, True)
    assert target.get(key, public=True) == b"image"
    # Idempotent, reversible, and the source remains intact.
    script.copy_objects(source, target, {(key, True)}, True)
    script.copy_objects(target, source, {(key, True)}, True)
    assert source.get(key, public=True) == b"image"
    target.put(key, b"different", public=True)
    with pytest.raises(RuntimeError, match="không ghi đè"):
        script.copy_objects(source, target, {(key, True)}, True)
    assert target.get(key, public=True) == b"different"


@pytest.mark.asyncio
async def test_product_keys_cannot_be_attached_to_another_product(monkeypatch):
    from unittest.mock import AsyncMock
    from uuid import uuid4

    from fastapi import HTTPException

    from app.modules.catalog import service
    from app.modules.catalog.schemas import ProductImageUpdateIn

    monkeypatch.setattr(service, "get_product", AsyncMock(return_value=SimpleNamespace(images=[])))
    db = SimpleNamespace(info={}, execute=AsyncMock())
    for image in (ProductImageUpdateIn(storage_key="products/" + "a" * 32 + ".jpg"),
                  ProductImageUpdateIn(r2_url="https://external.example/new.jpg")):
        with pytest.raises(HTTPException) as denied:
            await service.replace_product_images(db, uuid4(), [image])
        assert denied.value.status_code == 422
    db.execute.assert_not_called()
