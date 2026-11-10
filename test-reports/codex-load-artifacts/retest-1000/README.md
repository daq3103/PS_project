# Đo lại riêng 1000 VU

Đã chạy ngày 10/11/2026. Chỉ chạy lại khi có yêu cầu mới và đã kiểm tra mạng/IP, dữ liệu mẫu, cấu hình hiện tại.

Harness giữ phân vai/thao tác cũ, tăng 60 giây rồi giữ 120 giây, k6 2 CPU/3 GiB. Bỏ body không cần đọc. `session.py` bật miễn IP `10.253.247.2`, dùng `finally` khôi phục env/recreate API, probe 429 và dọn prefix. Dùng script cleanup chính thức có kiểm tra phụ thuộc nghiệp vụ. Không đặt đơn/thanh toán.

Đầu vào `catalog-load.json` và `images/` giống thư mục cha; bản sao giữ cục bộ. Khi tái tạo thư mục này cần chép hai đầu vào đó từ thư mục cha. `session.py` cần Docker, Python trên host, image k6 sẵn có, `.env` không có miễn chống spam và mạng `codex_load_net` chưa tồn tại. Mọi số liệu của lượt cũ vẫn giữ nguyên.

`monitor.jsonl` là tài nguyên/state theo thời gian; trường `vus:1000` là mức đích, VU thực tế tăng trong 60 giây đầu. `steady-summary.json` xác nhận 120 mẫu VU thực tế bằng 1000 từ raw k6. Req/s chính lấy từ summary k6, khác bộ giám sát do thời gian khởi động/kết thúc.

Không commit raw request JSONL, Docker events thô hoặc log có thể quá lớn. `events-summary.json` chỉ giữ start/die/restart/oom trong thời gian đo. Các lần recreate phục vụ bật/gỡ miễn nằm ngoài thời gian này.
