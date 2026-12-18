"""Direct R2 uploads: temporary keys are never attached directly to a product."""
import logging
import secrets
from datetime import UTC, datetime, timedelta
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID

from botocore.exceptions import ClientError
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import require_warehouse_or_owner
from app.core.rate_limit import enforce_rate_limit
from app.core.storage import S3Storage, validate_key
from app.models.catalog import Product, ProductVideoUpload
from app.models.user import User
from app.modules.catalog import service

logger = logging.getLogger(__name__)
# The parent catalog router already adds /api/v1.
router = APIRouter(prefix="/admin/products", tags=["catalog"])
MAX_VIDEO_BYTES = 100_000_000  # 100 MB, decimal units as shown in the UI.
UPLOAD_SECONDS = 1800
TEMP_PREFIX = "product-video-tmp/"
VideoSlot = Literal["description", "gallery"]


def video_url(key: str) -> str:
    validate_key(key)
    base = get_settings().public_media_base_url.rstrip("/")
    parsed = urlsplit(base)
    if parsed.scheme != "https" or not parsed.netloc or parsed.query or parsed.fragment:
        raise ValueError("Cần PUBLIC_MEDIA_BASE_URL HTTPS cho video R2")
    return base + "/" + key


def video_storage() -> S3Storage:
    settings = get_settings()
    video_url("product-videos/config.mp4")
    if not settings.r2_account_id and not settings.s3_endpoint_url:
        raise ValueError("Chưa cấu hình R2 endpoint")
    return S3Storage(settings, public_only=True)


def configured_storage() -> S3Storage:
    try:
        return video_storage()
    except ValueError:
        raise HTTPException(503, "Chưa cấu hình lưu trữ video R2. Vui lòng kiểm tra cấu hình máy chủ.") from None


class VideoStartIn(BaseModel):
    size_bytes: int = Field(gt=0, le=MAX_VIDEO_BYTES)
    content_type: str = Field(pattern=r"^video/mp4$")


class VideoStartOut(BaseModel):
    upload_id: UUID
    upload_url: str
    expires_in: int


class VideoOut(BaseModel):
    video_url: str | None


class VideoStatusOut(VideoOut):
    upload_available: bool
    max_bytes: int


def is_mp4(prefix: bytes) -> bool:
    # Inspect the actual file signature, not the browser's extension/MIME alone.
    if len(prefix) < 16 or prefix[4:8] != b"ftyp":
        return False
    size = int.from_bytes(prefix[:4], "big")
    brands = {prefix[8:12], *(prefix[i:i + 4] for i in range(16, min(size, len(prefix)), 4))}
    return size >= 16 and bool(brands & {b"isom", b"iso2", b"iso3", b"iso4", b"iso5", b"iso6", b"mp41", b"mp42", b"avc1", b"M4V "})


def object_info(storage: S3Storage, key: str) -> tuple[int, str, bytes]:
    try:
        info = storage.client.head_object(Bucket=storage.buckets[True], Key=key)
        response = storage.client.get_object(Bucket=storage.buckets[True], Key=key, Range="bytes=0-63")
        with response["Body"] as body:
            prefix = body.read(64)
        return info["ContentLength"], info.get("ContentType", ""), prefix
    except ClientError as exc:
        if exc.response["Error"]["Code"] in {"NoSuchKey", "404", "InvalidRange", "416"}:
            raise HTTPException(422, "Video chưa tải xong hoặc file trống. Hãy tải lại.") from None
        raise


def copy_video(storage: S3Storage, source: str, target: str):
    storage.client.copy_object(
        Bucket=storage.buckets[True], Key=target,
        CopySource={"Bucket": storage.buckets[True], "Key": source},
        MetadataDirective="REPLACE", ContentType="video/mp4",
        CacheControl="public, max-age=3600", ContentDisposition="inline",
    )


async def cleanup(storage: S3Storage, *keys: str | None):
    for key in keys:
        if key:
            try:
                await run_in_threadpool(storage.delete, key, public=True)
            except Exception:
                # A cleanup failure must not turn a committed update into an apparent failure.
                logger.warning("Product video cleanup failed; check R2 temporary-object lifecycle")


@router.get("/{product_id}/video", response_model=VideoStatusOut)
async def video_status(product_id: UUID, response: Response,
                       slot: VideoSlot = "description",
                       _user: User = Depends(require_warehouse_or_owner),
                       session: AsyncSession = Depends(get_db)):
    product = await service.get_product(session, product_id)
    available = True
    try:
        video_storage()
    except ValueError:
        available = False
    response.headers["Cache-Control"] = "private, no-store"
    current_url = product.gallery_video_url if slot == "gallery" else product.video_url
    return VideoStatusOut(video_url=current_url, upload_available=available, max_bytes=MAX_VIDEO_BYTES)


@router.post("/{product_id}/video/uploads", response_model=VideoStartOut, status_code=201)
async def start_upload(product_id: UUID, body: VideoStartIn,
                       user: User = Depends(require_warehouse_or_owner),
                       session: AsyncSession = Depends(get_db)):
    await service.get_product(session, product_id)
    await enforce_rate_limit(key="product:video-upload:" + str(user.id), limit=20, window_seconds=3600)
    storage = configured_storage()
    now = datetime.now(UTC)
    await session.execute(delete(ProductVideoUpload).where(ProductVideoUpload.expires_at < now))
    key = TEMP_PREFIX + str(product_id) + "/" + secrets.token_urlsafe(24) + ".mp4"
    pending = ProductVideoUpload(product_id=product_id, user_id=user.id, storage_key=key,
                                 size_bytes=body.size_bytes, expires_at=now + timedelta(seconds=UPLOAD_SECONDS))
    session.add(pending)
    await session.flush()
    # ContentLength is signed too: the capability is limited to the declared upload size.
    url = await run_in_threadpool(storage.client.generate_presigned_url, "put_object", Params={
        "Bucket": storage.buckets[True], "Key": key,
        "ContentType": "video/mp4", "ContentLength": body.size_bytes,
    }, ExpiresIn=UPLOAD_SECONDS)
    await session.commit()
    return VideoStartOut(upload_id=pending.id, upload_url=url, expires_in=UPLOAD_SECONDS)


@router.post("/{product_id}/video/uploads/{upload_id}/complete", response_model=VideoOut)
async def complete_upload(product_id: UUID, upload_id: UUID,
                          slot: VideoSlot = "description",
                          user: User = Depends(require_warehouse_or_owner),
                          session: AsyncSession = Depends(get_db)):
    await service.get_product(session, product_id)
    # Serialize replacements/deletions on the product, then lock its pending upload.
    product = await session.scalar(select(Product).where(Product.id == product_id).with_for_update().execution_options(populate_existing=True))
    pending = await session.scalar(select(ProductVideoUpload).where(
        ProductVideoUpload.id == upload_id, ProductVideoUpload.product_id == product_id,
        ProductVideoUpload.user_id == user.id,
    ).with_for_update())
    if not pending or pending.expires_at <= datetime.now(UTC):
        raise HTTPException(422, "Phiên tải video đã hết hạn hoặc không hợp lệ. Hãy tải lại.")
    storage = configured_storage()
    size, content_type, prefix = await run_in_threadpool(object_info, storage, pending.storage_key)
    if size != pending.size_bytes or size > MAX_VIDEO_BYTES or content_type != "video/mp4" or not is_mp4(prefix):
        await cleanup(storage, pending.storage_key)
        await session.delete(pending)
        await session.commit()
        raise HTTPException(422, "Video không hợp lệ. Chỉ nhận MP4 tối đa 100 MB, đúng dung lượng khai báo.")
    # Copy to an immutable key, so a still-valid upload URL cannot overwrite a published video.
    key = "product-videos/" + str(product_id) + "/" + secrets.token_urlsafe(24) + ".mp4"
    previous = product.gallery_video_storage_key if slot == "gallery" else product.video_storage_key
    temporary = pending.storage_key
    try:
        await run_in_threadpool(copy_video, storage, temporary, key)
        # Validate the copy as well; the signed staging URL may still be in use.
        copied_size, copied_type, copied_prefix = await run_in_threadpool(object_info, storage, key)
        if (copied_size, copied_type, copied_prefix) != (size, content_type, prefix):
            raise HTTPException(422, "Video đã thay đổi trong lúc xử lý. Hãy tải lại.")
        if slot == "gallery":
            product.gallery_video_storage_key = key
        else:
            product.video_storage_key = key
        await session.delete(pending)
        await session.flush()
        result = VideoOut(video_url=video_url(key))
        await session.commit()
    except Exception:
        await session.rollback()
        await cleanup(storage, key)
        raise
    await cleanup(storage, previous, temporary)
    return result


@router.delete("/{product_id}/video", status_code=204)
async def delete_video(product_id: UUID,
                       slot: VideoSlot = "description",
                       _user: User = Depends(require_warehouse_or_owner),
                       session: AsyncSession = Depends(get_db)):
    await service.get_product(session, product_id)
    product = await session.scalar(select(Product).where(Product.id == product_id).with_for_update().execution_options(populate_existing=True))
    previous = product.gallery_video_storage_key if slot == "gallery" else product.video_storage_key
    if previous:
        storage = configured_storage()
        if slot == "gallery":
            product.gallery_video_storage_key = None
        else:
            product.video_storage_key = None
        await session.flush()
        await session.commit()
        await cleanup(storage, previous)
    return Response(status_code=204)
