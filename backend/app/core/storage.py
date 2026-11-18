"""Media storage. Private objects are never exposed via a public URL."""
from pathlib import Path, PurePosixPath

from fastapi import HTTPException

from app.core.config import get_settings

CACHE_CONTROL = "public, max-age=31536000, immutable"


def validate_key(key: str) -> str:
    if not key or key.startswith("/") or "\\" in key or any(
        part in ("", ".", "..") for part in key.split("/")
    ) or str(PurePosixPath(key)) != key:
        raise ValueError("Storage key không hợp lệ")
    return key


class LocalStorage:
    def __init__(self, root: str | Path):
        self.root = Path(root).resolve()

    def path(self, key: str) -> Path:
        path = (self.root / validate_key(key)).resolve()
        if not path.is_relative_to(self.root):
            raise ValueError("Storage key ngoài thư mục")
        return path

    def put(self, key: str, data: bytes, *, public: bool = False):
        path = self.path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def get(self, key: str, *, public: bool = False) -> bytes:
        return self.path(key).read_bytes()

    def delete(self, key: str, *, public: bool = False):
        self.path(key).unlink(missing_ok=True)


class S3Storage:
    def __init__(self, settings=None, *, public_only: bool = False):
        import boto3
        from botocore.config import Config

        settings = settings or get_settings()
        endpoint = settings.s3_endpoint_url or (
            f"https://{settings.r2_account_id}.r2.cloudflarestorage.com"
            if settings.r2_account_id else None
        )
        if not all((settings.s3_access_key_id, settings.s3_secret_access_key.get_secret_value(),
                    settings.s3_bucket_public)) or (not public_only and not settings.s3_bucket_private):
            raise ValueError("Thiếu cấu hình S3")
        if settings.s3_bucket_public == settings.s3_bucket_private:
            raise ValueError("Bucket riêng tư phải khác bucket công khai")
        self.buckets = {True: settings.s3_bucket_public, False: settings.s3_bucket_private}
        if public_only:
            self.buckets.pop(False)
        self.client = boto3.client(
            "s3", endpoint_url=endpoint, region_name=getattr(settings, "s3_region_name", "") or ("auto" if settings.r2_account_id else "us-east-1"),
            aws_access_key_id=settings.s3_access_key_id,
            aws_secret_access_key=settings.s3_secret_access_key.get_secret_value(),
            config=Config(signature_version="s3v4", retries={"max_attempts": 3}),
        )

    def put(self, key: str, data: bytes, *, public: bool = False):
        self.client.put_object(Bucket=self.buckets[public], Key=validate_key(key), Body=data,
                               ContentType="image/jpeg", CacheControl=CACHE_CONTROL if public else "private, no-store")

    def get(self, key: str, *, public: bool = False) -> bytes:
        from botocore.exceptions import ClientError
        try:
            response = self.client.get_object(Bucket=self.buckets[public], Key=validate_key(key))
            with response["Body"] as body:
                return body.read()
        except ClientError as exc:
            if exc.response["Error"]["Code"] in ("NoSuchKey", "404"):
                raise FileNotFoundError(key) from exc
            raise

    def delete(self, key: str, *, public: bool = False):
        self.client.delete_object(Bucket=self.buckets[public], Key=validate_key(key))


def get_storage():
    settings = get_settings()
    if settings.storage_backend == "s3":
        from urllib.parse import urlsplit
        parsed = urlsplit(settings.public_media_base_url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc or parsed.query or parsed.fragment:
            raise ValueError("PUBLIC_MEDIA_BASE_URL phải là URL HTTP(S) của tên miền ảnh")
        return S3Storage(settings)
    return LocalStorage(settings.community_upload_dir)


def public_url(key: str) -> str:
    validate_key(key)
    settings = get_settings()
    if settings.storage_backend == "s3":
        if not settings.public_media_base_url:
            raise ValueError("Cần PUBLIC_MEDIA_BASE_URL cho ảnh công khai")
        return settings.public_media_base_url.rstrip("/") + "/" + key
    return "/api/proxy/api/v1/media/" + key


async def media_response(key: str, *, public: bool = False):
    from fastapi.responses import Response
    from starlette.concurrency import run_in_threadpool
    try:
        data = await run_in_threadpool(get_storage().get, key, public=public)
    except FileNotFoundError:
        raise HTTPException(404, "Không tìm thấy ảnh") from None
    return Response(data, media_type="image/jpeg", headers={
        "Cache-Control": CACHE_CONTROL if public else "private, no-store",
        "X-Content-Type-Options": "nosniff",
    })
