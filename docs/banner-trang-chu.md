# Banner quảng cáo trang chủ

Vào Quản trị → Hệ thống → Banner trang chủ (hoặc /admin/banners). Chủ web và nhân viên có quyền quản lý nền tảng có thể chỉnh; nhân viên kho/chăm sóc khách hàng thông thường không được sửa.

- Thêm ảnh JPG/PNG/WebP tối đa 5 MB/ảnh, tối đa 10 ảnh. Gợi ý ảnh ngang 1600 × 600 px. Ảnh được kiểm tra và tối ưu JPEG, bỏ metadata; lưu vào bucket R2/S3 công khai đã cấu hình cho video. Không phụ thuộc STORAGE_BACKEND local của ảnh sản phẩm cũ.
- Sửa mô tả ảnh, link khi bấm (ví dụ /shop, /p/ten-san-pham hoặc URL HTTPS), bật/tắt riêng từng ảnh, đưa lên/xuống hoặc xóa khỏi danh sách.
- Chỉnh tự chuyển từ 2–60 giây, mặc định 5 giây. Bật Hiển thị banner và bấm Lưu banner để cập nhật. Xem trước không tự công bố.
- Một ảnh đứng yên. Nhiều ảnh có hiệu ứng trượt, nút trước/sau, chấm chọn và nút tạm dừng; hỗ trợ vuốt trên điện thoại. Tạm ngừng khi rê chuột, focus hoặc tab ẩn. Người bật giảm chuyển động bắt đầu ở chế độ tạm dừng và vẫn chuyển ảnh thủ công được.
- Ảnh giữ trọn nội dung trong khung, không cắt chữ quảng cáo. Chỉ ảnh đầu tải ưu tiên; sau khi ảnh đầu sẵn sàng mới chuẩn bị ảnh kế tiếp. Khung cố định tránh nhảy bố cục, không tải lại cấu hình theo chu kỳ tại trình duyệt.
- Banner bật thay thế phần giới thiệu ảnh lớn trên đầu trang chủ. Tắt hoặc chưa có banner thì giữ giao diện giới thiệu cũ. Phần Shop/Trạm cứu hộ và danh sách sản phẩm giữ nguyên. Cấu hình đọc được lấy song song với sản phẩm ở server.
- Lưu thành công sẽ vô hiệu cache trang chủ sau commit; nếu tín hiệu cache lỗi, TTL 60 giây là dự phòng. Ảnh đã tải có tên riêng và cache dài. Xóa khỏi danh sách không thu hồi các bản ảnh đã được cache công khai.

## Triển khai

Có migration 0024_home_banners tạo bảng cấu hình mới. API tự chạy Alembic khi khởi động theo entrypoint hiện tại:

```bash
docker compose up -d --build --no-deps fastapi-api nextjs
```

Sau khi triển khai, mở /admin/banners để thêm ảnh và lưu. Mặc định tính năng tắt, không có quảng cáo tự tạo hoặc tự bật.
