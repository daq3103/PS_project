# Bật lại cache trang PetHome — 09/11/2026

Đã bật lại ISR, giữ **1 bản Next.js**. Bốn mức tải đọc 100/200/400/600 đều đạt. Không push, không thay hoặc khởi động lại PostgreSQL, Redis, FastAPI hay worker; không xóa dữ liệu thật. Hai tài khoản smoke tạm đã được xóa đúng UUID/tên sau khi thử, cùng phiên phụ thuộc.

## Đã sửa

- Layout gốc bỏ `force-dynamic`, đặt `revalidate=60`. `/`, `/shop` dùng ISR 60 giây. `/c/[category_slug]` tạo ISR khi truy cập lần đầu; danh mục có bộ lọc/phân trang được middleware rewrite sang trang dựng động, giữ nguyên URL và giao diện, fetch sản phẩm vẫn cache 60 giây. Tham số RSC/prefetch và tracking không làm trang danh mục gốc mất ISR.
- Giữ/đặt `force-dynamic` cho admin, account, cart, checkout, login, register, forgot/reset-password, track-order và đăng tin cứu hộ. Header middleware của trang riêng tư vẫn `no-store`, `noindex`. API phiên, giỏ hàng, liên hệ riêng và các thao tác ghi tiếp tục `no-store`.
- Trang cứu hộ công khai bỏ `force-dynamic`; chi tiết tin dùng ISR 30 giây, hồ sơ bé/minh bạch 60 giây. Trang danh sách đọc `searchParams` vẫn dựng động. Fetch: config **300 giây**, locations/pet-options **3600 giây**, danh sách/chi tiết tin **30 giây**; chỉ các GET cứu hộ công khai được cache, các GET riêng tư và thao tác ghi giữ nguyên.
- `/search` ra khỏi middleware `no-store`; `X-Robots-Tag: noindex, nofollow` đặt qua cấu hình header Next.js. Fetch sản phẩm 60 giây; nginx cache HTML **45 giây**, khóa chứa host và toàn bộ URL/query. Mọi cookie, Authorization, RSC/prefetch đều bypass; response có Set-Cookie không được lưu. Các URL công khai khác giữ TTL nginx 15 giây; thêm danh mục vào allowlist.
- Tất cả vị trí proxy có cache đều bật `proxy_cache_use_stale updating error timeout`, `proxy_cache_background_update on`, `proxy_cache_lock on`. Cấu hình proxy frontend dùng file include chung. Cache nginx tối đa 128 MiB; không cache trang/API riêng tư.
- Truyền `SITE_URL`, `SEO_ALLOW_INDEXING` vào build để metadata của bản dựng sẵn đúng ngay từ đầu; server vẫn đọc env khi revalidate. Compose build dùng network host để đọc API đang chạy ở `127.0.0.1:8000`, runtime vẫn dùng DNS nội bộ. Đổi hai env SEO nên rebuild để tránh metadata cũ trong cache.
- Dọn **53 lỗi lint có sẵn** của backend: thứ tự import, import/biến không dùng và tách câu lệnh cùng dòng. Không đổi nghiệp vụ; không triển khai lại backend.

## Kiểm chứng

- Backend: Ruff đạt; mypy phạm vi CI đạt **17 file**; pytest **104 passed, 0 skipped**. Dùng PostgreSQL/Redis/container thử riêng trên network nội bộ, không nối DB thật; đã xóa tài nguyên thử. Lượt thử đầu thiếu cấu hình khóa mã hóa và tên DB thử đúng tiền tố đã được sửa trước khi chạy đạt.
- Frontend: lint, `tsc --noEmit`, production build đạt; bộ Playwright trang chính có sẵn **10/10 desktop đạt**, không lỗi console nghiêm trọng/5xx. Harness Linux dùng Chromium và tắt analytics; sau timeout chụp ảnh admin ban đầu, thêm chờ `/login` và tắt animation khi chụp trong bản test tạm rồi chạy lại đạt. Không chạy các E2E ghi nghiệp vụ trên dữ liệu thật. Còn một cảnh báo ESLint có sẵn về ref trong admin community.
- Chỉ build/recreate `nextjs`, `nginx` bằng `sg docker -c 'docker compose ...'` và `--no-deps`. `nginx -t`, `/healthz`, `/readyz`, trang chủ/shop đạt. Đối chiếu container ID xác nhận các dịch vụ còn lại không đổi.
- Manifest từ **0 → 7 route dựng sẵn** (gồm `/_not-found`) và **3 mẫu route ISR**. Gọi trực tiếp Next.js: `/`, `/shop` trả `x-nextjs-cache: HIT`, TTL 60; danh mục không tồn tại trả 404 và được Next.js cache ở lần hai. Chưa có danh mục thật để smoke trang danh mục 200.
- Kiểm tra 7 URL với khóa cache mới: **MISS → HIT ở lần gọi thứ hai**. Sau hết hạn đã quan sát `STALE/UPDATING → HIT`. Xác nhận cache fetch trên đĩa có đúng TTL 60/30/300/3600. Hai query tìm kiếm có nội dung riêng, vẫn `noindex`.
- Smoke riêng tư: anonymous, hai cookie giả khác nhau và Authorization không hợp lệ đều **BYPASS**, `private, no-store`; không phản chiếu dữ liệu cookie giữa response. Thêm hai tài khoản tạm đăng nhập riêng, gọi xen kẽ hai vòng: `/auth/me` trực tiếp và qua API proxy luôn trả đúng người; trang công khai, login/cart/admin đều bypass và không có tên người kia. Đã xóa đúng hai UUID/tên thử; không lưu mật khẩu/token trong artifacts. API proxy tiếp tục fetch `no-store`.

## Đo tải đọc

k6 container `--cpus=2 --memory=1g --network host`, mỗi mức 120 giây, nghỉ 1 giây/vòng. Cùng 7 URL của báo cáo cũ: `/`, `/shop`, `/search?q=codex_load_`, `/tram-cuu-ho`, products, categories, community/posts. Giám sát khoảng 5 giây cộng thời gian Docker stats; dừng khi phát hiện CPU/RAM >85%, p95 >2 giây, lỗi >1%, restart/OOM; k6 cũng có ngưỡng tự hủy. Không chạm ngưỡng dừng.

| Người đồng thời | Request | p95 chung | p95 search | p95 cứu hộ | Lỗi |
|---:|---:|---:|---:|---:|---:|
| 100 | 82,761 | 6.9 ms | 8.2 ms | 7.0 ms | 0 |
| 200 | 165,851 | 9.9 ms | 11.1 ms | 10.5 ms | 0 |
| 400 | 329,385 | 17.1 ms | 20.0 ms | 18.8 ms | 0 |
| 600 | 492,324 | 18.1 ms | 20.1 ms | 19.2 ms | 0 |

CPU toàn máy cao nhất lấy mẫu **35.64%**, RAM **30.64%**; không restart/OOM, PID worker ổn định. Đây là người dùng HTTP, không tải đủ tài nguyên như trình duyệt.

Trước ở 400 người: p95 **2.374 ms**, search **2.870 ms**, cứu hộ **2.740 ms**, dừng sau khoảng 7 giây. Lần này ở 400: **17,1 / 20,0 / 18,8 ms**, chạy đủ 120 giây. **So sánh có giới hạn:** dữ liệu thử cũ đã được dọn; lần này products/categories/posts đều trả danh sách rỗng, chưa đại diện danh mục nhiều sản phẩm/bài viết. Không coi chênh lệch này là hệ số tăng tốc chính xác trên cùng dữ liệu.

## Rủi ro và số bản Next.js

Chưa cần thêm bản Next.js cho kịch bản đọc đã đo; giữ **1 bản**. Cần đo lại với dữ liệu đại diện, người dùng đăng nhập, truy cập nhiều query khác nhau và tải ghi trước khi kết luận sức chịu tải thực tế. Cache chỉ giảm render; không giải quyết tải hash mật khẩu/checkout. Ngưỡng giám sát không bắt chắc mọi đỉnh ngắn.

Dữ liệu có thể cũ theo TTL; khi upstream lỗi, nginx có thể tiếp tục trả bản cũ. Giá/tồn kho cuối cùng vẫn phải kiểm tra ở checkout. Query đa dạng làm giảm HIT và tăng dung lượng fetch cache; cần theo dõi đĩa. Nếu API lỗi khi prerender, nội dung dự phòng có thể được giữ đến lượt revalidate. Thay env SEO cần lưu ý cache như trên.

Bằng chứng và script tại `test-reports/codex-cache-artifacts/`: build/lint/typecheck/test, manifest, kiểm tra cache, summary k6, monitor và đối chiếu container. Raw k6 giữ local, không đưa file lớn vào commit. Không push Git.
