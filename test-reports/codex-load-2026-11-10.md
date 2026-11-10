# PetHome — đo tải ngày 10/11/2026

**Đã xác nhận 500 người ảo chạy đủ 3 phút, không lỗi. Chưa kết luận được 1.000 người: container k6 bị OOM ở giới hạn 1 GiB trước khi gửi request.** Máy PetHome chưa chạm ngưỡng quá tải trong các mức đo được. Làm trên branch hiện tại, không push.

## Cách đo và miễn chống spam tạm

Đã đọc báo cáo/harness cũ. Máy: 8 CPU logic, RAM 15,51 GiB. Giữ **80% xem, 15% tài khoản/giỏ/xem checkout, 5% đăng tin có ảnh**, nghỉ 3–10 giây, giữ cookie; không đặt đơn/gọi thanh toán. k6 **2 CPU/1 GiB**, qua nginx → BFF → API. Mỗi mức giữ tải 180 giây; kết thúc thao tác thêm 30 giây ở 100/300, 5 giây ở 500. Req/s và p95 lấy từ summary k6, gồm thời gian này.

Thêm `RATE_LIMIT_ALLOWLIST` mặc định rỗng, chỉ nhận **IP private chính xác**, từ chối CIDR/IP công khai/cấu hình lỗi. Chỉ miễn giới hạn tần suất cộng đồng theo người dùng/IP; vẫn giữ xác thực, CSRF, Turnstile. Giới hạn người dùng cũng cần miễn vì đăng tin lặp trong 3 phút. Không dùng header bypass hay đổi Cloudflare/nginx.

Mạng Docker riêng: k6 `10.253.247.2`, nginx `10.253.247.3`. API chỉ tin XFF từ proxy tin cậy, lấy hop không tin cậy từ phải sang trái. Nginx thay XFF bằng nguồn kết nối, BFF chuyển tiếp. IP k6 ngoài dải proxy `172.16.0.0/12`, nên khóa đúng là IP k6; log nginx đã xác nhận. Chỉ thêm IP đó vào `.env`, recreate API; không miễn IP nginx/gateway/mạng chung.

`finally` khôi phục env, recreate API và dọn dữ liệu khi lỗi. Sau mức 100, Docker stats gặp EOF lúc k6 tự xóa container; khôi phục đã chạy. Giữ kết quả đầy đủ từ summary/raw, sửa thu thập rồi tiếp tục 300, không chạy lại mức đã đạt.

## Kết quả

| Người ảo | Thời gian gồm kết thúc | Request | p95 | Lỗi HTTP | Req/s | Kết quả |
|---:|---:|---:|---:|---:|---:|---|
| 100 | 210 giây | 3.042 | 76,90 ms | 0% | 14,49 | Đạt |
| 300 | 210 giây | 9.110 | 58,01 ms | 0% | 43,38 | Đạt |
| 500 | 185 giây | 14.366 | 57,33 ms | 0% | 77,65 | Đạt |
| 1.000 | ≤4 giây | 0 | Không có | Không có | Không có | Dừng: **k6 OOM**, exit 137 |

Docker ghi nhận `oom` → `die` của k6 ở 1.000; chưa có request, dừng và không chạy lại. Container ứng dụng không restart/OOM lúc đo. Mọi HTTP ≥400, timeout, 429 đều tính lỗi.

Lấy mẫu khoảng 4 giây/lần, có thể lỡ đỉnh ngắn. CPU/RAM máy cao nhất **57,33% / 28,92%**; CPU đỉnh ở 100/300/500: **24,06% / 48,15% / 57,33%**. Chốt dừng: CPU/RAM máy >85%, p95 cửa sổ >2 giây, lỗi >1%, restart/OOM; thêm RAM container >85%. OOM k6 xảy ra trước mẫu đầu mức 1.000.

| Container | CPU đỉnh¹ | RAM đỉnh / giới hạn |
|---|---:|---:|
| API | 541,80% | 597,9 MiB / 2 GiB |
| Next.js | 88,97% | 170 MiB / 1,25 GiB |
| Worker | 3,46% | 105,8 MiB / 384 MiB |
| Nginx | 4,91% | 20,18 MiB / 128 MiB |
| PostgreSQL | 7,72% | 175,6 MiB / 2,25 GiB |
| Redis cache | 1,27% | 6,68 MiB / 384 MiB |
| Redis queue | 1,43% | 11,01 MiB / 384 MiB |
| k6, mức ≤500 | 35,30% | 825,8 MiB / 1 GiB |
| Beszel agent | 2,35% | 56,41 MiB / RAM máy |
| Beszel | 1,01% | 36,38 MiB / RAM máy |
| Cloudflared | 2,95% | 37,43 MiB / RAM máy |

¹ 100% CPU Docker = một lõi; CPU và RAM có thể đạt đỉnh khác thời điểm. RAM k6 tại OOM không lấy được bằng stats; sự kiện Docker là bằng chứng chạm giới hạn.

## Khôi phục, dọn dữ liệu và kết luận

**Đã gỡ allowlist khỏi env, recreate API, xác nhận cấu hình rỗng**, cả sau lỗi harness và OOM. Build/recreate API lần cuối với code đã lint; **11 test đạt**, gồm mặc định rỗng giữ cả hai giới hạn và 429 khi vượt hạn. Ruff đạt.

HTTP thật từ IP thường riêng cho test `10.253.247.4`: 4 tài khoản, mỗi tài khoản ≤3 tin; **10 tin trả 201, tin thứ 11 trả 429 theo IP**, kể cả gửi XFF giả của k6. Probe HTTP ASGI + Redis thật xác nhận IP thường vẫn bị giới hạn khi bật miễn, IP k6 bị giới hạn lại sau khi tắt. Đã xóa khóa probe, mạng test và container k6. Health cuối 200.

Dọn **184 tài khoản, 306 tin, 304 object ảnh tạm** cùng phiên/giỏ/phụ thuộc bằng script chọn đúng `codex_load_`. Còn **0** user/post/product/category test; đơn hàng trước/sau **0**. Giữ đủ ID mẫu: 9 danh mục, 60 sản phẩm, 18 tin, 9 bé, 120 lô, 19 upload; đọc được **79 object ảnh mẫu**. Xóa khóa login test/bộ đếm IP riêng; bộ đếm UUID người dùng đã xóa tự hết TTL, không reset Redis rộng hay khóa người thật.

**Máy phục vụ được khoảng 500 người theo nhịp này trong lượt 3 phút; chưa biết trần.** k6 không chạy JS/tải đủ tài nguyên như trình duyệt, không qua Cloudflare. Ở 500 người, p95 đăng ký **243 ms**, đăng nhập **225 ms**, tạo tin **56 ms**. Argon2 dùng 2 luồng/process × 4 worker, phù hợp với CPU tăng đầu lượt; chưa gây nghẽn vượt ngưỡng. Giới hạn gặp ở RAM k6, chưa phải API/DB.

Đề xuất: giảm RAM harness (chia sẻ catalog bằng SharedArray, rà bộ nhớ mỗi VU) rồi đo lại 1.000 với cùng giới hạn; chạy lâu hơn và tách tải đọc/tài khoản/ghi để tìm trần. Chưa cần tăng bản Next.js hay giảm độ mạnh băm mật khẩu chỉ từ kết quả này.

Bằng chứng: [kết quả](codex-load-artifacts/load-results.json), [tài nguyên](codex-load-artifacts/resource-summary.json), [khôi phục HTTP](codex-load-artifacts/http-restored.json), [OOM](codex-load-artifacts/k6-1000-events.jsonl), [dữ liệu sau dọn](codex-load-artifacts/integrity-after.json), [hướng dẫn và harness](codex-load-artifacts/README.md). Raw JSONL/log/ảnh đầu vào giữ trên máy; chỉ tổng hợp mẫu mới của phiên này, không trộn các lượt đọc/ghi cũ trong thư mục artifacts.
