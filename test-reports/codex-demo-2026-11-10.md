# PetHome — dữ liệu mẫu và tải mô phỏng, 10/11/2026

Đã đọc báo cáo cache, revalidate, R2 và empty gần nhất. Làm trên branch hiện tại, không push. Dữ liệu mẫu được giữ lại; dữ liệu `codex_test_`/`codex_load_` đã kiểm tra và dọn riêng. Không tạo đơn hàng, không gọi cổng thanh toán.

## Tài khoản và hệ thống

- Giữ nguyên tài khoản **nhanvien_pethome**. Mật khẩu chỉ ở `~/tai-khoan-nhanvien.txt`, không đưa vào báo cáo/artifacts.
- Ban đầu tài khoản có role customer, chưa có quyền; DB không có owner. Đã dùng CLI quản trị mới `backend/scripts/grant_staff_permissions.py` để cấp role `warehouse_staff` và đủ 6 quyền hiện có: warehouse, customer_support, rescue_manage, rescue_care, rescue_finance, platform_manage. CLI dùng schema quyền chính thức, ghi nhật ký (actor là tài khoản đích do chưa có owner), thu hồi phiên cũ; không sửa điều kiện phân quyền ứng dụng.
- Đăng nhập thật thành công. Dashboard/menu quản lý trả 200; danh sách phân quyền và TOTP owner trả 403. Quyền thu chi vận hành Shop/trạm thuộc nhóm nhân viên hiện có; chưa có nhóm tài chính owner riêng trong code. Không cấp role owner.
- API health/readiness đạt; migration **0021_product_storage (head)** đã chạy. Chỉ build/recreate Next.js để bổ sung sản phẩm mới ở trang chủ; không recreate DB/Redis/API/worker. Build/TypeScript/lint frontend và Ruff/biên dịch 6 script Python đạt; còn cảnh báo ref cũ.

## Dữ liệu giữ lại

**9 danh mục, 60 sản phẩm, 120 biến thể, 120 lô tồn kho, 60 ảnh sản phẩm; 18 tin cộng đồng/cứu hộ và 9 hồ sơ bé công khai.** Tạo qua API bằng chính tài khoản nhân viên, đủ tên/mô tả, giá VND, thương hiệu minh họa, loài/tuổi, size/khối lượng, tồn 30–49/biến thể và hạn dùng. Hai slug `thuc-an-hat`, `phu-kien` có thật; menu có thức ăn hạt, đồ chơi, phụ kiện. Trang chủ dùng thẻ sản phẩm hiện có và cache/tag hiện có.

Tin gồm 2 thất lạc, 1 tìm chủ, 15 nhận nuôi, trải trên Hà Nội, TP.HCM, Đà Nẵng, Hải Phòng, Cần Thơ. Giữ giới hạn 3 tin công khai/người/giờ; nhận nuôi đi qua API nhân viên. Module cộng đồng hiện chỉ có ba loại tin này, chưa có loại bài chia sẻ độc lập nên chưa tạo bài hướng dẫn riêng. Nội dung ghi rõ là mẫu, số `0900000000` giả và email `demo@example.invalid`.

Ảnh là **minh họa hình học tự tạo bằng Pillow, CC0-1.0**, không dùng ảnh bên thứ ba; script `scripts/generate_demo_images.py`. Đã tải qua API upload mới, lưu storage_key; toàn bộ object đọc được. Đợt này dùng đủ 60 lượt upload sản phẩm/giờ của nhân viên; cần chờ TTL nếu tải tiếp. Có 19 upload cộng đồng được ghi ID, gồm 18 ảnh gắn tin và 1 ảnh dư của lần tạo bị từ chối, cùng nằm trong kế hoạch xóa mẫu.

ID và nguồn: [du-lieu-mau-2026-11-10.json](du-lieu-mau-2026-11-10.json). Script xóa: `backend/scripts/cleanup_demo_data.py`, mặc định dry run, từ chối khi có dữ liệu nghiệp vụ mới phụ thuộc. **Chưa chạy xóa mẫu**. Hướng dẫn lệnh tại [README artifacts](codex-demo-artifacts/README.md).

Trang `/`, `/shop`, `/c/thuc-an-hat`, `/c/phu-kien`, `/tram-cuu-ho` và danh sách bé đều hiện dữ liệu mới. Thử sửa sản phẩm qua API: trang chủ mới sau **3,07 giây**, shop **3,11 giây**; đã khôi phục tên ban đầu.

## Tải và trình duyệt

K6 **2 CPU/1 GiB**, HTTP qua nginx/BFF, dự kiến 120 giây/mức; 80% xem, 15% tài khoản/giỏ, 5% đăng tin có ảnh. Nghỉ **3–10 giây/thao tác**, nhiều từ khóa/danh mục/sản phẩm; giữ cookie giữa vòng. Giám sát khoảng 4 giây/lần; mọi HTTP >=400, gồm 429, tính lỗi.

| VU | Thời gian | Request | p95 | Lỗi toàn lượt | Req/s | Kết quả |
|---:|---:|---:|---:|---:|---:|---|
| 100 | ~32 giây | 546 | 81,46 ms | 1/546 = 0,183% | 16,90 | Dừng: 429 đăng tin; lỗi cửa sổ 1,5625% >1% |
| 300 | — | — | — | — | — | Không chạy sau ngưỡng dừng |
| 500 | — | — | — | — | — | Không chạy sau ngưỡng dừng |
| 1000 | — | — | — | — | — | Không chạy sau ngưỡng dừng |

CPU host cao nhất **22,42%**, RAM **23,98%**; không restart/OOM. CPU Docker dưới đây tính theo một lõi (100% = một lõi); đỉnh CPU và RAM có thể khác thời điểm.

| Container | CPU cao nhất | RAM cao nhất / giới hạn |
|---|---:|---:|
| API | 52,78% | 493,5 MiB / 2 GiB |
| Worker | 0,26% | 105,5 MiB / 384 MiB |
| Next.js | 67,78% | 124 MiB / 1,25 GiB |
| Nginx | 1,56% | 17,81 MiB / 128 MiB |
| PostgreSQL | 5,49% | 165,3 MiB / 2,25 GiB |
| Redis cache | 1,27% | 6,38 MiB / 384 MiB |
| Redis queue | 1,48% | 10,52 MiB / 384 MiB |
| k6 | 4,07% | 161,1 MiB / 1 GiB |

**Giới hạn hiện tại là chống spam theo IP dùng chung**, không phải bằng chứng máy hết khả năng phục vụ. IP chỉ được đăng 10 tin/giờ; các lượt trước đã dùng một phần hạn mức. Không có allowlist sẵn, không nới/reset bộ đếm. Dừng sớm nên nhiều người chưa đến checkout; chưa thể kết luận tải 300–1000 hay tải ghi dài hạn. K6 không tải đủ JS/ảnh như trình duyệt.

Một lượt đầu 100 VU đã dừng ở ~45 giây vì script quên giữ cookie giữa vòng, gây 401; đã sửa harness, dọn dữ liệu rồi đo lại. Giữ riêng bằng chứng `load-harness-aborted-*`, không dùng để kết luận sức tải. Playwright cuối đạt: đăng nhập giao diện → danh mục → chi tiết → thêm/sửa giỏ → checkout (dừng trước đặt đơn), đăng tin có ảnh chờ duyệt; kiểm tra desktop/mobile. Không lỗi JS/HTTP trong lượt cuối; lượt đọc lại 11 trang bằng tài khoản nhân viên cũng đạt. Một lượt trước có React #418, chưa tái hiện; giữ log, chưa xác định nguyên nhân. Các lỗi locator/đọc body khi chuyển trang trong harness đã sửa và lưu log.

Ảnh: [trang chủ](codex-demo-artifacts/desktop-home.png), [giỏ](codex-demo-artifacts/cart.png), [checkout](codex-demo-artifacts/checkout-before-order.png), [tin đã gửi](codex-demo-artifacts/post-created.png). Summary/monitor/cache/browser/kiểm tra dọn dữ liệu ở [artifacts](codex-demo-artifacts/).

Sau đo đã xóa 46 tài khoản load qua hai đợt dọn, cùng phiên, giỏ, 10 tin tạm và 12 object ảnh; còn **0** user/product/category/post có tiền tố test/load. Tổng đơn hàng trước/sau là **0**. Bộ đếm chống spam có TTL được giữ để tránh làm sai cơ chế bảo vệ. Dữ liệu mẫu/79 object ảnh vẫn nguyên vẹn.

Đề xuất: đo tiếp trên môi trường staging có cấu hình allowlist IP test rõ ràng hoặc nhiều IP hợp lệ; giữ chống spam cho người dùng thường. Tách đo đọc và đo ghi để xác định năng lực từng phần, rồi chạy lại hỗn hợp đủ thời gian. Chưa có cơ sở tăng số bản Next.js hoặc tài nguyên máy từ lượt ngắn này.
