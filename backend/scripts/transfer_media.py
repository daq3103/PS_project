"""Copy managed media, keeping keys and source objects unchanged."""
import argparse
import hashlib

from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import AsyncSessionLocal
from app.core.storage import LocalStorage, S3Storage
from app.models.catalog import ProductImage
from app.models.community import CommunityUpload


async def transfer(direction: str, apply: bool):
    settings = get_settings()
    local = LocalStorage(settings.community_upload_dir)
    # Dry run never initializes a remote client or writes anything.
    async with AsyncSessionLocal() as session:
        products = (await session.scalars(select(ProductImage.storage_key).where(ProductImage.storage_key.is_not(None)))).all()
        community = (await session.scalars(select(CommunityUpload.object_key))).all()
    objects = {(key, True) for key in products if key} | {(key, False) for key in community}
    remote = S3Storage(settings) if apply else None
    source, target = (local, remote) if direction == "local-to-s3" else (remote, local)
    copy_objects(source, target, objects, apply)


def copy_objects(source, target, objects, apply: bool):
    for key, public in sorted(objects):
        print(f"{'COPY' if apply else 'DRY-RUN'} {'public' if public else 'private'} {key}")
        if not apply:
            continue
        assert source is not None and target is not None
        data = source.get(key, public=public)
        try:
            existing = target.get(key, public=public)
        except FileNotFoundError:
            target.put(key, data, public=public)
        else:
            if existing != data:
                raise RuntimeError(f"Đích đã có nội dung khác: {key}; dừng, không ghi đè")
        if hashlib.sha256(target.get(key, public=public)).digest() != hashlib.sha256(data).digest():
            raise RuntimeError(f"Kiểm tra dữ liệu thất bại: {key}")
    print(f"Hoàn tất: {len(objects)} ảnh. Không xóa nguồn, không sửa database.")


if __name__ == "__main__":
    import asyncio
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("direction", choices=["local-to-s3", "s3-to-local"])
    parser.add_argument("--apply", action="store_true", help="Thực hiện; mặc định chỉ liệt kê")
    args = parser.parse_args()
    asyncio.run(transfer(args.direction, args.apply))
