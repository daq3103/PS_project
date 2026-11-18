"""Editable public homepage banners, with bounded uploads and manager-only writes."""

from urllib.parse import urlsplit
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.core.database import get_db
from app.core.deps import require_warehouse_or_owner
from app.core.rate_limit import enforce_rate_limit
from app.models.navigation import HomeBannerSettings
from app.models.user import User
from app.modules.catalog.video import video_storage as banner_storage
from app.modules.catalog.video import video_url as public_url
from app.modules.community.upload_service import FORMATS, transform_image

router = APIRouter(prefix="/api/v1", tags=["homepage"])
MAX_UPLOAD = 5_000_000


class BannerSlide(BaseModel):
    id: UUID
    image_key: str = Field(pattern=r"^home-banners/[a-f0-9]{32}\.jpg$")
    alt_text: str = Field(min_length=1, max_length=150)
    href: str = Field(default="/shop", max_length=500)
    is_active: bool = True

    @field_validator("alt_text")
    @classmethod
    def title_not_empty(cls, value):
        if not value.strip():
            raise ValueError("Vui lòng nhập mô tả ảnh banner.")
        return value.strip()

    @field_validator("href")
    @classmethod
    def safe_link(cls, value):
        value = value.strip()
        if not value:
            return ""
        if "\\" in value or any(ord(char) < 32 or ord(char) == 127 for char in value):
            raise ValueError("Đường dẫn banner không hợp lệ.")
        if value.startswith("/") and not value.startswith("//"):
            return value
        url = urlsplit(value)
        if url.scheme != "https" or not url.hostname or url.username or url.password:
            raise ValueError("Dùng đường dẫn /shop, /p/... hoặc URL HTTPS đầy đủ.")
        return value


class BannerSettings(BaseModel):
    enabled: bool = False
    interval_seconds: int = Field(default=5, ge=2, le=60)
    slides: list[BannerSlide] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def check_slides(self):
        if len({slide.id for slide in self.slides}) != len(self.slides):
            raise ValueError("Các banner không được trùng mã.")
        if self.enabled and not any(slide.is_active for slide in self.slides):
            raise ValueError("Thêm và bật ít nhất một ảnh trước khi bật banner trang chủ.")
        return self


def output(row, *, public=False):
    if not row:
        return {"enabled": False, "interval_seconds": 5, "slides": []}
    settings = BannerSettings(enabled=row.enabled, interval_seconds=row.interval_seconds, slides=row.slides)
    slides = settings.slides if not public else [slide for slide in settings.slides if slide.is_active and settings.enabled]
    return {"enabled": settings.enabled, "interval_seconds": settings.interval_seconds,
            "slides": [{**slide.model_dump(mode="json"), "image_url": public_url(slide.image_key)} for slide in slides]}


@router.get("/home-banners")
async def public_banners(response: Response, db: AsyncSession = Depends(get_db)):
    response.headers["Cache-Control"] = "public, max-age=0, s-maxage=60"
    return output(await db.get(HomeBannerSettings, 1), public=True)


@router.get("/admin/home-banners")
async def admin_banners(response: Response, _user: User = Depends(require_warehouse_or_owner), db: AsyncSession = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    return output(await db.get(HomeBannerSettings, 1))


@router.put("/admin/home-banners")
async def save_banners(body: BannerSettings, _user: User = Depends(require_warehouse_or_owner), db: AsyncSession = Depends(get_db)):
    payload = body.model_dump(mode="json")
    await db.execute(insert(HomeBannerSettings).values(id=1, **payload).on_conflict_do_update(index_elements=["id"], set_=payload))
    await db.commit()
    return output(await db.get(HomeBannerSettings, 1))


@router.post("/admin/home-banners/images", status_code=201)
async def upload_banner(file: UploadFile = File(...), user: User = Depends(require_warehouse_or_owner)):
    await enforce_rate_limit(key=f"banner:upload:{user.id}", limit=40, window_seconds=3600)
    if file.content_type not in FORMATS:
        raise HTTPException(422, "Chỉ nhận ảnh JPG, PNG hoặc WebP.")
    raw = await file.read(MAX_UPLOAD + 1)
    if not raw or len(raw) > MAX_UPLOAD:
        raise HTTPException(413, "Ảnh banner cần có dung lượng từ 1 byte đến 5 MB.")
    data, width, height = await run_in_threadpool(transform_image, raw, file.content_type)
    key = f"home-banners/{uuid4().hex}.jpg"
    try:
        storage = banner_storage()
        await run_in_threadpool(storage.put, key, data, public=True)
        url = public_url(key)
    except Exception as exc:
        raise HTTPException(503, "Chưa tải được ảnh lên kho lưu trữ. Vui lòng thử lại.") from exc
    return {"image_key": key, "image_url": url, "width": width, "height": height}
