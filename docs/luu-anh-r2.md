# Lưu ảnh bằng Cloudflare R2

Mặc định `STORAGE_BACKEND=local`: không cần khóa, ảnh nằm trong volume `/app/data/community-uploads`. Ảnh sản phẩm ở thư mục `products/`. Database chỉ lưu key cho ảnh mới; link ngoài cũ vẫn giữ nguyên.

Ảnh cộng đồng luôn đọc qua API kiểm tra quyền, kể cả khi dùng R2. Bằng chứng cứu hộ và hóa đơn Shop tiếp tục lưu local, không chuyển vào bucket công khai. Chỉ ảnh hồ sơ động vật đã duyệt mới có API công bố riêng; không công bố chứng từ quỹ.

## Chuẩn bị R2

1. Trong Cloudflare, mở R2 Object Storage, tạo hai bucket khác nhau, ví dụ `pethome-public` và `pethome-private`.
2. Ở bucket public, Settings → Custom Domains → Connect Domain, gắn `anh.pethome.vn` (tên miền do anh quản lý trên Cloudflare). Chờ tên miền hoạt động. Bucket private không gắn tên miền, không bật r2.dev, không tạo quyền đọc công khai.
3. Trong trang R2, mở Manage R2 API Tokens, tạo token có quyền đọc/ghi object, giới hạn vào hai bucket trên. Lưu Access Key ID và Secret Access Key ở nơi an toàn. Không đưa khóa vào git hay gửi vào báo cáo.
4. Điền `.env` trên máy chủ:

```dotenv
STORAGE_BACKEND=local
R2_ACCOUNT_ID=<account-id>
S3_ENDPOINT_URL=
S3_ACCESS_KEY_ID=<access-key-id>
S3_SECRET_ACCESS_KEY=<secret-access-key>
S3_BUCKET_PUBLIC=pethome-public
S3_BUCKET_PRIVATE=pethome-private
PUBLIC_MEDIA_BASE_URL=https://anh.pethome.vn
```

Có thể điền `S3_ENDPOINT_URL` thay Account ID, ví dụ endpoint MinIO. Với AWS S3 dùng endpoint của vùng bucket và thêm `S3_REGION_NAME` tương ứng; mặc định client ký vùng us-east-1 (R2 dùng auto). Hai bucket không được trùng nhau. Backend không tạo bucket hoặc tự đổi quyền bucket. Chưa điền khóa thì giữ backend local.

## Chuyển ảnh, giữ nguyên key

Tạm ngừng upload trong lúc chuyển để tránh ảnh mới bị bỏ sót. Sao lưu database và volume trước. Script lấy danh sách ảnh sản phẩm và cộng đồng từ database, giữ nguyên key, kiểm tra SHA-256, không xóa nguồn hay sửa database. Link ngoài cũ không được tải về. Bằng chứng và hóa đơn giữ local.

```bash
# Chạy thử: chỉ liệt kê, không ghi và không gọi S3
 docker compose exec fastapi-api python scripts/transfer_media.py local-to-s3
# Sao chép thật (cấu hình R2 đã điền, backend vẫn local)
 docker compose exec fastapi-api python scripts/transfer_media.py local-to-s3 --apply
```

Script dừng nếu đích đã có cùng key nhưng nội dung khác. Có thể chạy lại sau khi xử lý lỗi. Khi tất cả ảnh đã sao chép thành công, đổi `STORAGE_BACKEND=s3`, rồi:

```bash
docker compose build fastapi-api fastapi-worker nextjs
docker compose up -d --no-deps fastapi-api fastapi-worker nextjs
# API tự chạy alembic upgrade head khi khởi động
```

Biến tên miền ảnh được truyền vào bước build Next.js để cập nhật CSP và next/image. Sau khi bật, thử xem ảnh sản phẩm, ảnh cộng đồng và kiểm tra người không có quyền không xem được ảnh riêng tư. Không xóa bản local trước khi xác nhận đủ ảnh.

Muốn quay về local: tạm ngừng upload, chạy `python scripts/transfer_media.py s3-to-local` rồi thêm `--apply`, sau đó đổi `STORAGE_BACKEND=local` và tạo lại ba service. Không đổi database. Ảnh đã xóa khỏi sản phẩm không được chuyển; muốn dọn object dư cần kiểm tra riêng, không xóa hàng loạt.

Tài liệu Cloudflare: [bucket và tên miền công khai](https://developers.cloudflare.com/r2/buckets/public-buckets/), [khóa API và endpoint S3](https://developers.cloudflare.com/r2/api/tokens/).
