# Đo tải 10/11/2026

Harness tái dùng từ `../codex-demo-artifacts/`, đổi 180 giây/mức và k6 dùng mạng riêng `codex_load_net`, IP `10.253.247.2`, gọi nginx tại `10.253.247.3`. K6 vẫn giới hạn 2 CPU/1 GiB, giữ cookie, nghỉ 3–10 giây. `session.py` dùng `finally` để trả `.env` về nguyên bản, recreate API, xác nhận cấu hình rỗng và dọn prefix. Không chạy lại khi chưa kiểm tra mạng/IP trống và dữ liệu đầu vào.

`RATE_LIMIT_ALLOWLIST` chỉ dành cho IP riêng của máy phát tải; tuyệt đối không điền IP nginx/BFF, gateway hay mạng dùng chung. Chỉ địa chỉ private chính xác, không CIDR; mặc định rỗng. Không có header bypass. Nginx thay XFF, BFF chỉ chuyển tiếp XFF được ingress thay. Không đổi Cloudflare/nginx để cho phép header bí mật.

`probe-enabled.json` và `probe-restored.json`: HTTP ASGI gọi guard thực tế với Redis đang chạy, khóa riêng, không ghi DB. Khóa probe được xóa đúng tên trong finally. `http-restored.json`: kiểm tra HTTP thật qua nginx/BFF/API bằng 4 user tạm, 10 tin được tạo, tin thứ 11 bị 429 theo IP; cố giả XFF của k6. Dữ liệu được dọn lại sau probe. Đây là kiểm tra khôi phục, không đưa vào số đo tải.

JSONL thô, ảnh đầu vào và log build giữ trên máy. Summary, kết quả tổng hợp, monitor tổng hợp và bằng chứng an toàn được commit. Không lưu mật khẩu hoặc nội dung env.
