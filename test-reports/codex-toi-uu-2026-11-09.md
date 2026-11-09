# Tối ưu PetHome — 09/11/2026

**Đã triển khai; backend đạt 104/104 test. Đọc đạt 200 người đồng thời, dừng ở 400 vì p95 >2 giây. Tải ghi chưa đo lại vì toàn bộ phép đo phải dừng.**

**Các thay đổi**

- `docker-compose.yml`: FastAPI từ 640 MiB lên **2 GiB**, giữ 4 worker. Tổng giới hạn 7 dịch vụ **6,75 GiB**, còn khoảng 8,76 GiB ngoài ngân sách container cho hệ điều hành, Beszel và dịch vụ khác trên máy thực tế 15,51 GiB. Các giới hạn khác giữ nguyên; không sửa `docker-compose.4gb.yml`.
- `backend/app/core/security.py`: pool riêng **2 thread/worker** cho hash/verify, semaphore dùng chung cả hàm đồng bộ. Luồng đăng ký, đăng nhập và đặt lại mật khẩu trong `auth_service.py`, `password_reset.py` chuyển sang await pool, không chặn event loop. Slot nằm trong thread nên request bị hủy không nhả slot khi Argon2 còn chạy. Giữ nguyên `PasswordHasher()` mặc định; tối đa 8 phép Argon2 trên 4 worker, khoảng 512 MiB bộ nhớ băm, chưa tính ứng dụng.
- `nginx/nginx.conf`: cache 15 giây chỉ cho GET/HEAD của `/`, `/shop`, `/tram-cuu-ho`, `/api/v1/products`, `/api/v1/categories`, `/api/v1/community/posts`; khóa gồm host và toàn bộ query. Mọi cookie, Authorization và request RSC/prefetch đều bypass; không lưu response có Set-Cookie. Trang/API cá nhân, tài khoản, giỏ, thanh toán, admin không thuộc allowlist. Header `Vary: Cookie, Authorization`, `private, no-store` cho request bị loại; JS/CSS/font có tên băm trong `/_next/static/` dùng cache immutable một năm. Cache đĩa tối đa 128 MiB, metadata 16 MiB. Không sửa Next.js.
- `upload_service.py`: bắt `SyntaxError` của Pillow, trả **422** cho PNG sai checksum.
- Test mới `backend/tests/test_password_concurrency.py`: giới hạn đồng thời, không chặn event loop, hủy request, hash/verify thật với tham số mặc định và PNG hỏng. Sửa override analytics trong `test_analytics.py` theo quyền hiện hành; cách ly dữ liệu cho `test_v2_regressions.py` bằng truncate chỉ trên database thử có kiểm tra tên. Thêm `scripts/check_public_cache.py` kiểm tra HIT/bypass, trang riêng tư và file tĩnh.

**Kiểm chứng và triển khai**

Backend chạy một luồng trong container riêng, PostgreSQL/Redis tạm trên network `--internal`, không dùng DB/volume thật: **104 passed, 0 skipped**, 16,68 giây. Runner chỉ nối Internet lúc cài pytest rồi chuyển hoàn toàn sang mạng nội bộ. Đã xóa cả ba container và network tạm.

Đã build/recreate **chỉ `fastapi-api`, `fastapi-worker`, `nginx`**, dùng `docker compose up -d --build --no-deps --force-recreate ...`. Worker dùng chung mã backend nên cũng được cập nhật. `/healthz`, `/readyz`, trang chủ và `/login` trả 200; đăng ký 201, đăng nhập 200, lấy hồ sơ có phiên thành công. Kiểm tra cache trước/sau tải đều đạt. Dịch vụ vẫn hoạt động nên không cần rollback; đã giữ image cũ và mốc Git trong artifacts để khôi phục khi cần.

**Đo tải lại**

k6 container `--cpus=2 --memory=1g --network host`; mỗi cấp dự kiến 120 giây, nghỉ 1 giây/vòng, cùng 7 URL đọc như lần trước. Đây là người dùng HTTP, không phải trình duyệt tải đủ tài nguyên. Thứ tự đã chọn: đọc 10→25→50→100→200→400, sau đó mới ghi. Việc chọn thứ tự này khiến **không thực hiện được tải ghi** khi cấp đọc 400 chạm ngưỡng; không tiếp tục sau điều kiện dừng.

| Đọc: người đồng thời | Request | p95 | 5xx/timeout | Kết quả |
|---:|---:|---:|---:|---|
| 10 | 8.057 | 45,4 ms | 0 | Đạt |
| 25 | 20.300 | 40,7 ms | 0 | Đạt |
| 50 | 40.551 | 41,9 ms | 0 | Đạt |
| 100 | 80.500 | 45,0 ms | 0 | Đạt |
| 200 | 95.501 | 626,1 ms | 0 | Đạt, khoảng 784 request/giây theo k6 |
| 400 | 3.824 | 2.374,1 ms | 6 timeout, 0,157%; không 5xx | Dừng sau khoảng 7,3 giây giám sát |

Mỗi cấp đạt chạy đủ 120 giây tải, thêm thời gian hoàn tất request/giám sát. Lấy mẫu khoảng 5 giây, cộng thời gian Docker stats; k6 cũng tự hủy theo p95/lỗi. Không bảo đảm bắt được đỉnh rất ngắn. Giám sát thêm RestartCount, OOMKilled, cgroup memory.events và PID worker. CPU toàn máy đỉnh lấy mẫu **29,11%**, RAM **27,75%**; FastAPI memory.peak **489,4 MiB**, bộ đếm OOM/oom_kill bằng 0, PID worker ổn định. Đây chủ yếu là tải đọc, **chưa chứng minh RAM/độ trễ dưới tải băm mật khẩu đồng thời**.

So với trước: mức đọc đã xác nhận **25 → 200**, không có nghĩa trần cũ là 25. Ghi trước **không đạt 10 vì OOM**; ghi sau **chưa xác định**. Kịch bản ghi đăng ký/đăng nhập/upload/đăng bài đã được giữ lại, fixture đã bổ sung lô tồn kho và stock movement hợp lệ; chưa có số liệu để tuyên bố các bước đó đạt dưới tải.

**Nút nghẽn và việc tiếp theo**

Ở 400, p95 riêng `/search` khoảng **2,87 giây**, `/tram-cuu-ho` **2,74 giây**; API công khai khoảng 0,2–0,3 ms. Mẫu cuối Next.js dùng 125,83% CPU Docker (khoảng 1,26 CPU logic), host còn dư tài nguyên. Dữ liệu chỉ ra phía render Next.js/đợi cache là điểm chậm tiếp theo; chưa đủ chứng cứ để quy toàn bộ nguyên nhân cho CPU. Nên tối ưu/cache tìm kiếm theo query, đo render và thời điểm cache hết hạn, cân nhắc refresh nền có kiểm soát. Ở đợt đo mới, **ưu tiên ghi 10→25→… trước** để xác nhận hiệu quả chống OOM và độ trễ hàng đợi Argon2; giữ nguyên chống spam/độ mạnh mật khẩu.

**Dọn dữ liệu và Git**

Đã xóa tài khoản smoke cùng 2 refresh token, sản phẩm/biến thể/danh mục/lô/stock movement thử; không xóa dữ liệu thật hay reset Redis chung. Sau dọn: quét cột chuỗi/JSON toàn metadata và khóa Redis xác nhận **0 `codex_load_`**, **0 ảnh mồ côi**. Đã revalidate tag catalog, kiểm tra các trang/API không còn nội dung thử. API/worker/nginx cuối cùng running, OOM=false, restart=0.

Commit code local trên nhánh hiện tại: `d3c0b8f`, `002b969`; báo cáo được commit riêng. **Không push.** Bằng chứng tại `test-reports/codex-tune-artifacts/`: log test/build, smoke, k6 summary/raw, monitor, cleanup và verification; không ghi mật khẩu hay khóa bí mật.
