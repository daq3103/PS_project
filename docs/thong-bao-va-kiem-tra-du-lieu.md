# Thông báo thao tác và kiểm tra thông tin nhận hàng

Thông báo dùng chung ở góc màn hình cho Shop, tài khoản, Trạm cứu hộ và quản trị. Áp dụng cho các thao tác thay đổi dữ liệu qua API: tạo/sửa/xóa, giỏ hàng, đặt/hủy đơn, hồ sơ/địa chỉ, xác thực, hỗ trợ, kho, danh mục/sản phẩm/ảnh/video, phân quyền, khuyến mãi, duyệt tin và vận hành trạm. Tải dữ liệu, kiểm tra phiên và đọc trạng thái nền không tự bật thông báo.

- Thành công chỉ xuất hiện sau phản hồi thành công của API. Yêu cầu cần xử lý tiếp dùng thông báo thông tin: xác thực hai bước, báo giá, tác vụ đang chờ, hồ sơ cần duyệt. Không đánh dấu đã trả tiền khi chỉ vừa đặt đơn hoặc mở link thanh toán.
- Khi nhận được thay đổi trạng thái đã trả tiền từ backend, trang đang theo dõi hiện thông báo khoản thu. Webhook vẫn là nguồn xác nhận, không dùng tham số success trên URL.
- Lỗi API/kết nối có thông báo lỗi, vẫn giữ lỗi tại biểu mẫu khi đã có. Tải video chỉ báo thành công sau bước lưu hoàn tất, không báo thành công lúc mới cấp URL upload.
- Thông báo tồn tại ngắn trong sessionStorage để không mất khi chuyển trang đầy đủ; không chứa mật khẩu, OTP, khóa API hay URL ký upload. Tối đa ba thông báo, gộp trùng, có nút đóng. Nếu trình duyệt chặn storage vẫn hiển thị trong bộ nhớ. Không dùng quyền thông báo hệ điều hành.
- Các form có ràng buộc HTML và ValidatedForm nhận thông báo tổng hợp khi dữ liệu thiếu. Các thao tác phân trang, đổi tab/bộ lọc và chỉ tải dữ liệu vẫn phản hồi bằng nội dung trên màn hình.

## Checkout và sổ địa chỉ

Bấm kiểm tra tổng tiền/đặt hàng khi dữ liệu thiếu vẫn được phản hồi; chỉ khóa nút khi đang gửi. Lỗi hiển thị cạnh từng trường, liên kết với ô nhập qua aria-describedby và focus tới trường sai đầu tiên.

Địa chỉ được nhập tự do, chỉ bắt buộc không để trống và tối đa 255 ký tự. Chấp nhận “Hà Nội” hoặc “228 Xuân Đông Phúc Lộc Hà Nội”, không yêu cầu dấu phẩy, số nhà hay tên phường/xã. Giao diện chỉ gợi ý ghi chi tiết để giao hàng thuận tiện. Cùng quy tắc áp dụng ở backend cho báo giá, checkout và sổ địa chỉ.

Điện thoại được kiểm tra định dạng và đầu số di động/cố định Việt Nam, loại chữ, sai độ dài và chuỗi lặp. Checkout hỗ trợ định dạng quốc tế bắt đầu bằng dấu +; các trường tài khoản/sổ địa chỉ giữ giới hạn số Việt Nam của API hiện tại. Không thay thế xác minh quyền sở hữu số bằng OTP.

## Kiểm tra

- Backend: `tests/test_delivery_validation.py` và fixture `tests/fixtures/delivery-inputs.json`, kiểm tra qua Pydantic và HTTP để chặn đầu vào sai trước khi tạo đơn; cập nhật địa chỉ mặc định đơn lẻ vẫn được phép.
- Frontend: các trường hợp cùng fixture được đối chiếu với backend. Kiểm thử trình duyệt cục bộ bằng API giả cho Shop/quản trị/trạm, chuyển trang, lỗi mạng/API, lưu trữ bị chặn, gộp/đóng/hết hạn thông báo; checkout ở 320/390/1440 px và sổ địa chỉ.
- Không tạo đơn hàng hoặc chuyển tiền thật trong kiểm thử.

Triển khai cần build lại backend và frontend, không cần migration:

```bash
docker compose up -d --build --no-deps fastapi-api fastapi-worker nextjs
```

## Điều chỉnh theo file Kiểm tra web

- Trang sản phẩm có Mua ngay cạnh Thêm vào giỏ. Mua ngay chỉ chuyển mẫu/số lượng được chọn sang checkout; giá, hàng còn bán, tồn kho và tổng tiền vẫn kiểm tra ở backend. Đơn mua ngay không xóa các món khác trong giỏ. Danh sách items rỗng bị từ chối.
- Ảnh chính có khung cố định, ảnh phụ chọn được nằm bên dưới trong cùng chiều rộng. Chính sách nằm dưới ảnh; mô tả và video cũng giới hạn trong cột ảnh. Video vẫn chỉ tải khi người dùng bấm phát.
- Tài khoản dùng khung có đường viền/nền nhẹ; từng đơn hàng được tách thành thẻ riêng.
- Sau khi xác nhận đơn payOS, màn hình tự chờ và hiển thị QR do payOS trả về, cùng tổng tiền/hạn thanh toán. Worker dùng qrcode để tạo ảnh PNG ngay trên máy chủ từ dữ liệu QR đã xác thực; không gửi thông tin ngân hàng sang dịch vụ tạo ảnh QR bên thứ ba. Cần build lại cả worker để có thư viện mới.
- Công việc tạo thanh toán chạy nền qua outbox (lượt quét mỗi 15 giây); UI đọc trạng thái mỗi 3 giây khi đang chờ. QR có thể mất vài giây để sẵn sàng. Giao diện chỉ hiển thị QR trong website, không có nút chuyển sang hosted checkout payOS. Đơn cũ/khôi phục không có dữ liệu QR sẽ hướng dẫn liên hệ shop; không tạo giao dịch mới chỉ để lấy QR.
- Tiếp tục thanh toán mở QR của chính đơn cũ. Khi trả đủ/thừa hoặc đơn được hủy (kể cả hủy do hết hạn), backend và UI ẩn hành động thanh toán theo trạng thái. Webhook có chữ ký hợp lệ vẫn là nguồn đối soát; bấm nút hoặc success=true không xác nhận đã nhận tiền.
- Kiểm thử bổ sung: test_direct_checkout_qr.py (ảnh PNG, dữ liệu sai, bảo toàn giỏ, retry worker) và test_payment_status_api.py (phân quyền, không cache, ẩn link/QR sau thanh toán/hủy). Luồng frontend được kiểm tra với API giả ở 320/390/1440 px, mua ngay, QR, xác nhận tiền và mở lại đơn. Chưa chuyển tiền thật.

## Tự điền thông tin checkout

Checkout lấy họ tên, email và số điện thoại đã lưu trong tài khoản sau đăng nhập (bao gồm Google). Nếu có địa chỉ giao hàng mặc định thì ưu tiên tên/số điện thoại người nhận và địa chỉ đó; nếu chưa chọn mặc định thì dùng địa chỉ đầu tiên. Email là tùy chọn, được gửi theo đơn để backend sử dụng luồng thông báo hiện có. Thông tin người dùng đã tự sửa hoặc xóa trên form không bị ghi đè khi dữ liệu tải chậm. Lỗi tải sổ địa chỉ không chuyển khách đã đăng nhập về login; vẫn dùng được thông tin hồ sơ. Đăng nhập Google thông thường chỉ cung cấp tên/email, không tự lấy số điện thoại hoặc địa chỉ từ Google.

## Màn hình chờ thanh toán payOS

Sau khi xác nhận đơn payOS, checkout mở riêng màn hình “Quét mã để thanh toán”, hiển thị tổng tiền và QR ngay khi backend tạo xong. Trong lúc tạo mã có trạng thái đang tải; không hiển thị trang/nút theo dõi hoặc thông báo đặt hàng thành công ở bước này. Chỉ khi backend trả payment_status=paid mới chuyển nội dung sang “Thanh toán thành công” và thông tin theo dõi đơn. Nhận thừa tiền hiển thị cần đối chiếu, hủy đơn hiển thị đã hủy; không coi các trạng thái đó là thanh toán thành công. COD vẫn xác nhận đặt hàng ngay. Việc tạo đơn chờ trong database là cần thiết để gắn QR, giữ hàng và đối soát webhook, không phải bằng chứng đã nhận tiền.

## Lưu thông tin nhận hàng lần đầu

Khi xác nhận đơn đầu tiên bằng tài khoản chưa có sổ địa chỉ, backend tự lưu tên người nhận, số điện thoại và địa chỉ thành địa chỉ mặc định. Checkout lần sau dùng dữ liệu đó để tự điền. Lưu cùng transaction tạo đơn, không lưu lúc mới báo giá hoặc khi đặt hàng lỗi; không tạo thêm khi gửi lại cùng yêu cầu. Khách chưa đăng nhập không được gắn dữ liệu vào tài khoản. Địa chỉ đã có được giữ nguyên để không thay đổi mặc định khi mua gửi người khác. Chỉ lưu thông tin nhận hàng trong mục Tài khoản → Địa chỉ giao hàng, không thay email/số điện thoại đăng nhập hoặc họ tên hồ sơ bằng tên người nhận. Đơn payOS có thể đang chờ trả tiền khi lưu thông tin; việc lưu địa chỉ không xác nhận đã thanh toán. Không cần migration.

## Hiển thị thông tin nhận hàng cho chủ đơn

Trang theo dõi nhận đầy đủ số điện thoại và địa chỉ khi người đang đăng nhập là chủ đơn. Cả tra cứu bằng mã/số điện thoại và liên kết token đều kiểm tra quyền này ở backend. Người xem bằng token hoặc phiên khách chưa đăng nhập vẫn nhận dữ liệu che bớt; không mở thông tin theo tham số tự khai báo từ trình duyệt. Địa chỉ full_address được ưu tiên hiển thị, không đổi dữ liệu đã lưu trong đơn.
