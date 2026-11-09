# Xóa cache khi dữ liệu thay đổi — PetHome

Theo yêu cầu ngày 09/11/2026; hoàn tất sau 00 giờ ngày 10/11, giờ Việt Nam. Commit trên branch hiện tại, không push.

## Đã làm

- `POST /api/revalidate` kiểm tra secret bằng so sánh thời gian cố định, chỉ nhận 5 nhóm tag cho phép: `products`, `categories`, `community`, `rescue`, `station-config`. Gọi `revalidateTag` và `revalidatePath` cho mẫu trang chi tiết/danh mục, kể cả trang từng trả “không tìm thấy”. Secret được tạo ngẫu nhiên trong `.env`, không đưa vào Git hoặc báo cáo.
- Next.js bỏ publish cổng 3000; FastAPI gọi thẳng `nextjs:3000` trong mạng Compose. Nginx chặn `/api/revalidate` và các đường dẫn con bằng 404. Không tin header IP do người gọi tự gửi để cấp quyền.
- Các fetch công khai có cache được gắn tag qua `nextTags`: danh sách sản phẩm, danh mục, tin cộng đồng, hồ sơ bé/minh bạch, cấu hình/bộ lọc trạm và menu. Menu còn mang tag danh mục để đổi tên/ẩn danh mục cập nhật đúng. Chi tiết sản phẩm và tồn kho vốn `no-store` vẫn đọc mới trực tiếp.
- SQLAlchemy thu thay đổi khi flush và khi chạy lệnh ghi hàng loạt, chỉ gửi sau commit thành công. Bao phủ API và worker: tạo/sửa/xóa/ẩn sản phẩm, biến thể, ảnh, danh mục; sửa/duyệt/gỡ/đóng/đổi trạng thái tin; dữ liệu cứu hộ. Rollback không gửi. Đổi danh mục xóa cả cache danh mục và các danh sách sản phẩm phụ thuộc; không xóa toàn bộ website.
- Task nền giữ tham chiếu riêng; Redis gom tag giữa các tiến trình trong **2 giây**, rồi gọi HTTP timeout **2 giây**. Lỗi chỉ ghi tên loại lỗi, không ghi secret/body, không làm hỏng request ghi dữ liệu. Bỏ hàng đợi revalidate sản phẩm cũ bị trùng; vẫn nhận các job cũ còn tồn.

## Lựa chọn nginx

Không cài module purge. Hạ cache HTML/API công khai từ 15/45 xuống **1 giây**, giữ Next.js ISR/fetch cache để tiết kiệm render. Nginx chỉ dùng bản cũ cho người đọc đồng thời **trong lúc một request đang cập nhật**, tắt cập nhật nền và bỏ stale khi error/timeout. Như vậy tránh nhiều request cùng dựng lại trang khi hết hạn. Request làm mới gặp lỗi vẫn trả lỗi; người đọc đồng thời có thể nhận bản cũ lúc request đó còn chạy. Cookie/Authorization/RSC vẫn bypass, không lưu response có Set-Cookie.

Độ mới bình thường gồm gom 2 giây, nginx tối đa 1 giây và thời gian dựng trang. Đây là cập nhật trong vài giây, không cam kết tuyệt đối khi dịch vụ hoặc mạng bị lỗi. Nếu thông báo bị mất/lỗi, TTL Next.js cũ vẫn là cơ chế dự phòng; không có hàng đợi bền vững/retry cho thông báo này.

## Kiểm chứng

- Ruff đạt; mypy phạm vi CI **17 file** đạt; pytest **108 passed**, không skip. Test gồm commit/rollback, ghi hàng loạt, gom thông báo qua Redis và lỗi HTTP không lộ nội dung. PostgreSQL/Redis thử nằm trên network riêng tên `codex_test_…`, đã xóa sau test; không chạy test trên DB thật.
- Next.js lint, TypeScript và production build đạt. Có cảnh báo ref ESLint đã tồn tại ở trang admin community.
- Chỉ build/recreate các dịch vụ ứng dụng `nextjs`, `nginx`, `fastapi-api`, `fastapi-worker`; không recreate PostgreSQL/Redis thật. `nginx -t`, health/readiness đạt. Không thay schema.
- Thử qua API thật bằng tài khoản quản trị tạm có xác minh hai lớp; tên/slug/SKU dữ liệu mới đều có tiền tố `codex_test_`. Sản phẩm xuất hiện/sửa tên/ẩn/đăng lại/xóa, danh mục tạo/sửa/xóa, tin tạo/sửa chờ duyệt/duyệt/đóng/gỡ đều kiểm tra ở trang công khai. Sau khi sửa tin, nội dung tạm ẩn chờ duyệt đúng nghiệp vụ. API tin bị gỡ trả 404; HTML Next.js streaming có thể trả HTTP 200 nhưng không còn nội dung tin.
- Các UUID thử, phiên đăng nhập, bản ghi archive và job thông báo liên quan được dọn đúng phạm vi. Xác nhận không còn user/category/product/post có tiền tố thử. Không xóa dữ liệu thật.
- Qua nginx, POST route thường, dấu `/` cuối và `%2f` đều 404; cổng host 3000 không còn mở. Trong Docker: secret sai 401, tag lạ 400, secret/tag đúng 200.

## Đo tải đọc

K6 `--cpus=2 --memory=1g --network host`, 7 URL công khai, mỗi mức 60 giây, nghỉ 1 giây/vòng. K6 có ngưỡng tự hủy; giám sát CPU/RAM host, p95/lỗi theo cửa sổ khoảng 5 giây, container restart/OOM và PID worker. Dừng nếu CPU/RAM >85%, p95 >2 giây, lỗi >1% hoặc restart/OOM.

| Người đồng thời | Request | p95 chung | Lỗi |
|---:|---:|---:|---:|
| 200 | 82,600 | 11.15 ms | 0 |
| 400 | 160,636 | 31.64 ms | 0 |

Cả hai mức chạy đủ 60 giây. CPU host cao nhất **25.28%**, RAM **28.77%**; không restart/OOM, không mất PID worker. Thử thay đổi dữ liệu trên bản cuối: sản phẩm/danh mục khoảng **2–4.0 giây**; sửa/duyệt/đóng/gỡ tin khoảng **2,2 giây**.

Các lần đã dừng và giữ bằng chứng: (1) khởi chạy ngay sau recreate backend, còn 502/PID đang khởi động; (2) 200 người đạt nhưng 400 người vượt p95/lỗi khi tắt hoàn toàn stale gây dồn render lúc hết hạn. Sau đó chờ readiness và sửa nginx chỉ cho stale lúc updating như trên. Một lượt 400 khác dừng nhầm do bộ giám sát thấy tiến trình `docker exec python` kiểm tra dọn dữ liệu; đối chiếu xác nhận các PID worker cũ không đổi. Đã sửa bộ giám sát để phát hiện PID cũ bị mất, chạy lại riêng 400 và không exec API khi đo. Không bỏ qua kết quả lỗi.

Đây là tải HTTP đọc, dữ liệu công khai đã dọn sạch; chưa đại diện kho/tin lớn hoặc người đăng nhập. Bằng chứng và script ở `test-reports/codex-revalidate-artifacts/`; raw k6/log lớn giữ local.
