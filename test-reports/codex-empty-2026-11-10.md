# PetHome — trang lỗi và dữ liệu rỗng, 10/11/2026

Đã sửa trên branch hiện tại, không push. Không sửa backend, không tạo/xóa dữ liệu thật. API hiện có 0 danh mục, sản phẩm, tin cộng đồng và hồ sơ bé.

## Đã sửa

- Thêm 404, error và global-error có giao diện đầy đủ; có điều hướng, tìm kiếm, giỏ hàng, chân trang, nút thử lại/link về trang chủ, shop, cứu hộ. Boundary riêng cho storefront, admin, tài khoản và cứu hộ giữ bố cục khu vực. Admin giữ menu phân quyền, thêm chân trang.
- Hai danh mục mặc định và mục menu chưa có bản ghi trả **200**, giữ tiêu đề/bộ lọc, báo “Chưa có sản phẩm nào trong mục này” và link xem mục khác. Dùng chung cấu hình danh mục mặc định cho trang chủ/shop. Slug lạ và URL lạ vẫn trả **404**, có đầy đủ giao diện.
- Phân biệt lỗi API với bản ghi không tồn tại ở danh mục, sản phẩm, tin và hồ sơ bé.
- Rà shop, tìm kiếm, cộng đồng, danh sách bé, minh bạch, giỏ hàng, tài khoản, đơn hàng và các bảng admin. Bổ sung trạng thái rỗng cho địa chỉ, hồ sơ/ảnh/lời nhắn, đồng hành, điều phối/lịch/hiện vật, quỹ/chiến dịch/hoàn tiền và nhật ký cứu hộ. Trang chủ hiện chỉ có giới thiệu/liên kết, không có danh sách sản phẩm nổi bật/tin động.
- Sửa bảng Lô hàng và Khuyến mãi bị tràn ngang mobile.

## Kết quả kiểm tra

- Docker: chỉ chạy `docker compose up -d --build --no-deps nextjs`. Đối chiếu ID xác nhận mọi dịch vụ khác không đổi. Đã dọn container thử.
- Frontend TypeScript, lint, production build: đạt. Còn một cảnh báo ref cũ ở admin community. Backend không đổi nên không chạy lại test backend.
- Playwright bản đang chạy: **42/42** lượt ở **390px/1440px**, gồm đủ 8 URL yêu cầu. Không lỗi JavaScript, không tràn ngang. Console chỉ có thông báo HTTP 404 đúng dự kiến ở URL không tồn tại. Bấm thực tế 404 → shop → menu → giỏ hàng → tìm kiếm: đạt cả hai kích thước.
- Bản Next.js cách ly, API giả chỉ đọc: **48/48** lượt tài khoản/admin/lỗi upstream đạt, gồm các tab cứu hộ. Thêm **2/2** lượt cố ý gây lỗi render admin: vẫn có menu, chân trang và nút thử lại. Không dùng tài khoản thật; đây là kiểm tra giao diện, không thay thế kiểm tra nghiệp vụ/phân quyền. Root/global error được build/typecheck, không chủ động gây lỗi root trên ứng dụng thật.
- Hồi quy danh mục: đạt các trường hợp mặc định, menu tùy chỉnh, slug sai, metadata, lỗi API, danh mục thật rỗng, bộ lọc/phân trang.
- Đã đọc `codex-cache-*`, `codex-revalidate-*`; giữ TTL/tag/ISR, middleware và nginx. Trang rỗng có TTL **60 giây**, revalidate `categories` trả 200 và chuyển các trang danh mục rỗng/404 từ **HIT → MISS**. Không cache vĩnh viễn, không cần ghi dữ liệu thử.

Lưu ý sẵn có: các route cứu hộ có loading/streaming nên nội dung không tìm thấy có thể trả HTTP 200 kèm noindex. Không đổi cơ chế này. `/c/abc-khong-co` và `/khong-ton-tai` đều xác nhận trả 404.

## Ảnh và bằng chứng

[Thư mục ảnh, script và kết quả](codex-empty-artifacts/): `before-390/1440-*` và `after-390/1440-*` bao phủ đủ 8 URL; `fixture-*` là môi trường cách ly.

| Ví dụ | Trước | Sau |
|---|---|---|
| Thức ăn hạt mobile | [ảnh](codex-empty-artifacts/before-390-thuc-an-hat.png) | [ảnh](codex-empty-artifacts/after-390-thuc-an-hat.png) |
| Phụ kiện desktop | [ảnh](codex-empty-artifacts/before-1440-phu-kien.png) | [ảnh](codex-empty-artifacts/after-1440-phu-kien.png) |
| URL lạ desktop | [ảnh](codex-empty-artifacts/before-1440-page-404.png) | [ảnh](codex-empty-artifacts/after-1440-page-404.png) |

Đã giữ log lượt đầu: chụp ảnh bị timeout `networkidle`; fixture thiếu trường dữ liệu và phát hiện hai lỗi tràn ngang. Đã sửa, chạy lại đạt; kiểm tra cache có chờ ISR cập nhật nền.
