# Video sản phẩm trên Cloudflare R2

Mỗi sản phẩm có một video MP4 tối đa 100 MB (100.000.000 byte). PostgreSQL chỉ giữ khóa file; video nằm trong R2 Standard. 20 video tối đa chiếm khoảng 2 GB, chưa tính ảnh/file khác và file tạm. Hạn mức miễn phí áp dụng tổng tài khoản; không đảm bảo miễn phí theo số sản phẩm.

## Cấu hình một lần cho gaumeoshop.com

1. Trong Cloudflare, mở R2 và tạo bucket Standard, ví dụ `gaumeoshop-media`. Bucket này chỉ chứa nội dung được phép công khai; không dùng bucket chứng từ riêng tư.
2. Trong Settings của bucket, Custom Domains → Add → nhập `media.gaumeoshop.com`. Domain chính cần thuộc tài khoản Cloudflare quản lý bucket. Đợi tên miền kết nối và chứng chỉ HTTPS hoạt động. Không thay bản ghi website chính. Không cần mua domain mới. URL r2.dev chỉ phù hợp thử nghiệm, không dùng cho production.
3. Tạo R2 S3 API token có quyền Object Read & Write, chỉ cho bucket này. Lưu Access Key ID / Secret Access Key vào `.env` trên máy chủ, không đưa vào Git hay chat.
4. Dùng các biến đã có (thêm vào `.env` nếu chưa có):

```dotenv
# Giữ STORAGE_BACKEND hiện tại nếu muốn ảnh cũ tiếp tục lưu local.
STORAGE_BACKEND=local
R2_ACCOUNT_ID=<account-id-cloudflare>
S3_REGION_NAME=auto
S3_ENDPOINT_URL=
S3_ACCESS_KEY_ID=<access-key-id>
S3_SECRET_ACCESS_KEY=<secret-access-key>
S3_BUCKET_PUBLIC=gaumeoshop-media
PUBLIC_MEDIA_BASE_URL=https://media.gaumeoshop.com
```

Video luôn dùng R2, độc lập STORAGE_BACKEND của ảnh. Không cần bucket private khi chỉ bật video. Nếu đang dùng STORAGE_BACKEND=s3 cho ảnh/chứng từ thì giữ nguyên toàn bộ cấu hình public/private cũ, hai bucket phải khác nhau. Token hiện tại phải tiếp tục có quyền với các bucket đang dùng; đừng thay bằng token chỉ có quyền bucket video nếu còn cần đọc bucket riêng tư.

5. Trong bucket → Settings → CORS policy, dùng cấu hình bên dưới. Giữ www nếu dùng www; thêm origin thử nghiệm chính xác khi cần, không dùng wildcard:

```json
[
  {
    "AllowedOrigins": ["https://gaumeoshop.com", "https://www.gaumeoshop.com"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["content-type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

6. Thêm Object lifecycle rule: chỉ áp dụng prefix `product-video-tmp/`, xóa sau 1 ngày. File tải dở hoặc tải xong nhưng đóng cửa sổ sẽ tự được dọn. Không áp dụng quy tắc này cho `product-videos/` vì đó là video đã lưu. File tạm dùng chung bucket công khai, tên ngẫu nhiên; chỉ tải nội dung sản phẩm được phép công khai.
7. Build và thay container ứng dụng sau khi điền cấu hình:

```bash
docker compose up -d --build fastapi-api fastapi-worker nextjs
```

API tự chạy migration `0022_product_video` theo entrypoint hiện tại. Frontend phải build lại vì CSP cần origin R2 upload và domain phát video từ build args. Không đưa khóa bí mật vào frontend; frontend chỉ nhận Account ID, endpoint và domain công khai.

## Sử dụng

Vào Quản trị → Sản phẩm → Sửa → Thông tin → Mô tả chi tiết. Chọn file MP4 và giữ cửa sổ đến khi báo đã lưu. Video tải/thay/xóa được lưu ngay, độc lập nút Lưu thông tin.

Để đặt video giữa các đoạn, đặt con trỏ trong ô mô tả rồi bấm Chèn tại con trỏ; dấu `[video]` xác định vị trí. Bấm Lưu thông tin để lưu nội dung/vị trí. Nếu không chèn dấu, video hiện cuối mô tả. Xem trước để kiểm tra.

Nên xuất MP4 H.264 với âm thanh AAC, bật fast start khi xuất/nén video. Hệ thống kiểm tra dung lượng, MIME và chữ ký MP4, không tự chuyển codec hay tạo nhiều độ phân giải. File MP4 dùng codec không được trình duyệt hỗ trợ có thể không phát được.

## Tốc độ và luồng lưu trữ

- Trang sản phẩm chỉ render nút xem với khung tỷ lệ cố định. Trước khi khách bấm không có thẻ video, không có request video, không tự tải metadata và không tự phát.
- Khách bấm mới tạo thẻ video và bắt đầu phát từ domain R2, có nút điều khiển/tua và playsInline. Không chuyển dữ liệu video qua Next.js/FastAPI.
- Upload trực tiếp từ trình duyệt đến S3 API R2 bằng URL ký 30 phút, ràng buộc Content-Type và Content-Length. Các request website chỉ mang JSON nên không bị giới hạn upload 100 MB của Cloudflare proxy hoặc 10 MB của Nginx hiện tại.
- Chỉ người có quyền quản lý nền tảng và phiên xác thực hợp lệ được khởi tạo, hoàn tất hoặc xóa. Phiên upload gắn với sản phẩm và tài khoản, có hạn dùng.
- Backend đối chiếu dung lượng/kiểu file/chữ ký từ R2, sao chép sang khóa công khai mới rồi kiểm tra lại và lưu database. URL tải tạm không thể ghi đè video đã gắn sản phẩm. Chỉ xóa video cũ sau commit thành công. Lỗi dọn file được log, không làm thao tác đã lưu trở thành lỗi.
- Video sản phẩm là tài nguyên công khai; ẩn sản phẩm không thu hồi URL đã biết hoặc bản đã được cache. File cũ có thể còn trong cache tối đa theo chính sách cache (ứng dụng gửi max-age=3600; quy tắc Cloudflare có thể ghi đè).
- Nếu R2 lỗi khi xóa file cũ, kiểm tra log và dọn object không còn được tham chiếu. Lifecycle chỉ tự dọn file tạm. Sản phẩm được lưu trữ/xóa mềm vẫn giữ video để có thể khôi phục.

## Kiểm tra trước khi bật thật

Sau khi cấu hình R2: upload một video thử, mở trang sản phẩm ở điện thoại và desktop; Network phải không có request .mp4 trước khi bấm, sau khi bấm video phải phát/tua được. Thử thay và xóa video. Chỉ thực hiện trên sản phẩm thử hoặc bản nháp.

Tài liệu Cloudflare: [Public buckets](https://developers.cloudflare.com/r2/buckets/public-buckets/), [CORS](https://developers.cloudflare.com/r2/buckets/cors/), [Presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/), [Lifecycle](https://developers.cloudflare.com/r2/buckets/object-lifecycles/), [Giá R2](https://developers.cloudflare.com/r2/pricing/).
