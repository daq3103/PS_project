# Thanh toán và vận hành Shop

COD luôn có trong checkout. Khách xem báo giá cuối rồi mới xác nhận đặt. Đơn COD mới chờ nhân viên xác nhận; nếu chưa xác nhận sau 24 giờ sẽ được hủy và nhả hàng. Mẫu cũ tự xác nhận COD đã được thay bằng luồng này.

## Bật thanh toán online qua payOS

1. Tạo tài khoản tại https://my.payos.vn, xác minh cá nhân/doanh nghiệp theo yêu cầu và tạo kênh thanh toán gắn tài khoản ngân hàng.
2. Trong `.env` ở gốc project, đặt:

```dotenv
PAYMENT_PROVIDER=payos
PAYOS_CLIENT_ID=gia_tri_tu_kenh_cua_ban
PAYOS_API_KEY=gia_tri_tu_kenh_cua_ban
PAYOS_CHECKSUM_KEY=gia_tri_tu_kenh_cua_ban
APP_PUBLIC_URL=https://ten-mien-cua-ban
```

3. Cấu hình webhook của đúng kênh tới `https://ten-mien-cua-ban/api/v1/webhooks/payos`. Việc xác nhận webhook thực hiện trên kênh của bạn, không được tự đăng ký hộ khi chưa có tài khoản/khóa.
4. Tạo lại API và worker để nhận biến môi trường mới:

```powershell
docker compose -f docker-compose.yml -f docker-compose.4gb.yml up -d --no-build --no-deps --force-recreate fastapi-api fastapi-worker
```

Thiếu cấu hình hoặc địa chỉ HTTPS thì lựa chọn online được ẩn; khách vẫn chọn COD. Chỉ các khóa server ở trên được dùng; không tạo `NEXT_PUBLIC_PAYOS_*`. Không sử dụng bộ mô phỏng để nhận tiền thật.

Link thanh toán được worker tạo sau khi đơn đã lưu. Checkout đợi tối đa khoảng một phút để hiện liên kết. Có thể mở lại ở Đơn hàng của tôi. Nếu nhà cung cấp lỗi, vào Việc cần xử lý để xem và thử lại sau khi sửa cấu hình. Webhook xác nhận khoản thu ngay khi payOS gửi thông báo. Worker còn đối soát tối đa 5 giao dịch đang chờ/thiếu tiền mỗi phút, trong 48 giờ gần nhất, qua phản hồi API payOS có xác thực chữ ký. Các đơn được luân phiên theo lần kiểm tra cuối để không bỏ đói đơn cũ.

URL quay lại từ payOS chỉ mở trang theo dõi. Không dùng tham số `success` từ trình duyệt để ghi nhận đã trả. Quyền xem đơn được kiểm tra bằng phiên hiện tại hoặc liên kết riêng gửi trong email. Token tra cứu không được đưa vào return/cancel URL gửi sang nhà cung cấp.

## Phí giao hàng

`SHIPPING_BASE_FEE` cộng `SHIPPING_PER_KG_FEE` cho mỗi kg làm tròn lên từ tổng cân nặng sản phẩm. Đây là phí shop thu của khách, hiển thị trước đặt đơn; không phải báo giá trực tiếp từ GHN. Cân nặng vận đơn phải bao gồm bao bì và được nhân viên nhập khi ghi nhận vận đơn.

Muốn tự động tạo vận đơn với GHN/GHTK/Viettel Post cần tích hợp adapter, địa chỉ theo mã hãng, token và quy trình đối soát riêng. Hiện tại hãy tạo vận đơn trong tài khoản hãng rồi nhập hãng, mã, cân nặng và số kiện tại chi tiết đơn hàng. Vận đơn mô phỏng chỉ dành cho phát triển.

## Kho và hủy đơn

- Nhập lô có hạn dùng khi sản phẩm yêu cầu. `INVENTORY_MIN_SHELF_LIFE_DAYS` là biên toàn shop; 0 vẫn loại lô hết hạn hôm nay và trước đó. Cần chọn biên phù hợp thời gian giao trước khi bán thật.
- Đóng gói giữ nguyên lượng thực có. Bấm Giao hàng lúc thực sự bàn giao mới xuất kho và tiêu thụ giữ chỗ.
- Hủy trước bàn giao nhả giữ chỗ. Đơn đã có khoản thu tạo việc cần hoàn/đối chiếu; chưa tự đánh dấu đã hoàn.
- Đơn lịch sử đã xuất kho theo cơ chế cũ lúc đóng gói phải kiểm tra thủ công trước hủy. Không cộng hàng vào kho bằng cách hủy đơn.

## Hỗ trợ và công việc chờ

Khách vào Tài khoản → Yêu cầu hỗ trợ và đổi trả. Nhân viên có quyền chăm sóc khách hàng xử lý tại Quản trị → Hỗ trợ khách hàng. Quyền kho không tự mở được yêu cầu riêng của khách. Trạng thái gồm đã tiếp nhận, đang xử lý, chờ khách phản hồi và đóng.

Quản trị → Việc cần xử lý hiển thị tác vụ chờ/lỗi và khoản tiền cần đối chiếu. Sau khi thực hiện hoàn hoặc xử lý với ngân hàng bên ngoài, chủ cửa hàng lưu chứng từ duy nhất và nội dung giải quyết. Nút này ghi nhận xử lý thủ công, không tự chuyển tiền. Chưa có quy trình hoàn một phần/đổi trả theo dòng đầy đủ.

Tác vụ được lưu trong PostgreSQL và chỉ hoàn tất sau khi hàm xử lý xong. Lease 3 phút phục hồi khi worker dừng; sau 5 lần thất bại công việc được giữ ở trạng thái cần kiểm tra. Email có khóa gửi lại để giảm trùng; không cam kết gửi đúng một lần vô thời hạn khi nhà cung cấp không hỗ trợ cơ chế đó.

## Kiểm thử an toàn

`backend/scripts/test_commerce_plan.py` tự tạo database `pethome_plan_test_*`, migrate, chạy pytest và xóa riêng database đó. Cần runtime có pytest/pytest-asyncio. Trong local dùng container hạn chế RAM; không chạy pytest trực tiếp trên database shop. Hai Redis dùng database 15 cho bộ test, không xóa database Redis của hệ thống.

Backup trước migration ở `.local-backups/pethome-before-plan-0010.dump`. Đây là dữ liệu nội bộ có thông tin tài khoản; không commit hoặc gửi công khai. Kiểm thử khôi phục đã chạy trên database thử, không thay cho backup ngoài máy/WAL của môi trường bán thật.


## Tự cập nhật kết quả trên giao diện

Checkout đọc `GET /api/v1/orders/{order_id}/payment` mỗi 3 giây khi chờ thanh toán online. Endpoint kiểm tra quyền xem đơn và trả `payment_status`, `order_status`, `checkout_url`, `reservation_expires_at`; gửi `Cache-Control: private, no-store`. Có link thanh toán không làm dừng kiểm tra. Khi backend đã ghi nhận đủ tiền, màn hình tự đổi nhãn và ẩn link/QR thanh toán; đơn hủy cũng ẩn thao tác thanh toán.

Trang theo dõi đơn và Đơn hàng của tôi tự cập nhật mỗi 10 giây khi đang chờ thanh toán, 20 giây cho các bước vận hành còn lại. Đọc theo mã đơn/số điện thoại hoặc tracking token đã được xác minh, không suy ra đã trả từ tham số `success`/`status` của URL. Khi tiếp tục thanh toán từ danh sách đơn, trình duyệt ghi nhớ đúng đơn được chọn để tra cứu khi payOS chuyển về.

Chỉ kiểm tra khi tab hiển thị; tạm dừng ở tab ẩn, kiểm tra ngay khi quay lại tab hoặc mạng kết nối lại, không chạy nhiều request đồng thời. Dừng theo dõi checkout sau khi nhận tiền/hủy, dừng theo dõi vận hành khi đã giao/hủy. Lỗi mạng giữ nguyên kết quả đã xác minh và tiếp tục thử lại. Không tạo link thanh toán mới hoặc tạo giao dịch khi kiểm tra trạng thái.

Webhook payOS vẫn là nguồn xác nhận khoản thu: đủ tiền tự chuyển `unpaid` → `paid` và `pending` → `confirmed`. Trả thiếu/trả dư hiển thị riêng. Đóng gói/giao/đã giao chỉ hiển thị khi backend được nhân viên hoặc tích hợp vận chuyển cập nhật, không tự đổi chỉ vì đã trả tiền.

Triển khai thay đổi này cần build lại cả API và frontend:

```bash
docker compose up -d --build --no-deps fastapi-api nextjs
```

Không cần migration cho việc đồng bộ giao diện. Bộ kiểm thử API nằm ở `backend/tests/test_payment_status_api.py`; kiểm thử trình duyệt dùng API giả, không chuyển tiền thật.

Trang quản trị đơn hàng và chi tiết đơn đang mở cũng tự cập nhật mỗi 10 giây khi tab hiển thị; giữ bộ lọc và dữ liệu biểu mẫu đang nhập.

## Khôi phục đơn đã trả tiền nhưng chưa đồng bộ

Build lại API/worker để có tính năng đối soát, rồi chạy lệnh theo mã đơn:

```bash
docker compose up -d --build --no-deps fastapi-api fastapi-worker nextjs
docker compose exec -T fastapi-api python -m app.modules.payment.reconcile EPL3ONOL33
```

Lệnh chỉ lấy giao dịch từ API merchant payOS qua HTTPS và kiểm tra chữ ký, mã đơn, liên kết, số tiền, tổng các giao dịch. Từng mã giao dịch được dùng chung bảng chống trùng WebhookEvent với webhook. Không tạo thông báo giả, không chuyển tiền, không ghi paid dựa trên URL phía trình duyệt. Các sự kiện từng không khớp payment có thể được khôi phục nếu chính dữ liệu giao dịch khớp lại đầy đủ. Sai liên kết/số tiền/chữ ký sẽ dừng mà không ghi nhận tiền. Không in khóa hay thông tin tài khoản ngân hàng vào log. Đơn đã hủy vẫn đi vào nghiệp vụ đối soát/hoàn tiền, không tự mở lại đơn hoặc tồn kho.

Sự cố kiểm tra ngày 14/11/2026: API payOS có chữ ký hợp lệ xác nhận EPL3ONOL33 đã nhận đủ 2.000 VND lúc 17:37:13 +07:00. Đã xác nhận lại webhook kênh về https://gaumeoshop.com/api/v1/webhooks/payos thành công. Đây là xác nhận cấu hình hiện tại, chưa đủ để kết luận nguyên nhân webhook trước đó bị lỡ; cần log giao nhận/thực thi trên máy chủ để xác định. Chưa chạy lệnh đối soát trên database sản xuất từ phiên phát triển.
