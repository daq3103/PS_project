"""Add editable Shop policy pages and seed their initial content."""

import sqlalchemy as sa

from alembic import op

revision = "0027_policy_pages"
down_revision = "0026_free_shipping_rules"
branch_labels = None
depends_on = None


def upgrade():
    pages = op.create_table(
        "policy_pages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("slug", sa.String(80), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("product_summary", sa.String(120), nullable=True),
        sa.Column("is_published", sa.Boolean(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("slug", name="uq_policy_pages_slug"),
        sa.CheckConstraint("sort_order >= 0", name="ck_policy_pages_sort_order"),
    )
    op.bulk_insert(
        pages,
        [
            {
                "slug": "doi-tra",
                "title": "Chính sách đổi trả và hoàn tiền",
                "content": """**Gâu Meo Shop** muốn khách yên tâm khi mua thức ăn và phụ kiện cho thú cưng. Khi có việc cần đổi, trả hoặc hoàn tiền, quý khách liên hệ shop theo thông tin tại trang [Liên hệ](/chinh-sach/lien-he).

### 1.1. Trường hợp shop hỗ trợ đổi hoặc trả

- Giao sai sản phẩm, thiếu hàng, hàng không đúng mô tả trên website.
- Hàng bị móp, ướt, vỡ hoặc hư trong lúc vận chuyển.
- Hàng lỗi do nhà sản xuất, hết hạn sử dụng tại thời điểm giao, hoặc thức ăn/đồ dùng có dấu hiệu hỏng (mốc, mùi lạ, bao bì phồng…) dù còn nguyên hoặc mới mở để kiểm tra.
- Quý khách đổi ý trong thời hạn dưới đây, với hàng còn đủ điều kiện.

### 1.2. Thời hạn

- **Hàng lỗi, giao sai, hư khi vận chuyển, hết hạn:** báo shop càng sớm càng tốt, tốt nhất trong **7 ngày** kể từ ngày nhận. Lỗi ẩn (ví dụ thức ăn bên trong hỏng, phụ kiện hỏng sau vài lần dùng đúng cách) thì báo ngay khi phát hiện, kèm ảnh hoặc video.
- **Đổi ý (không phải lỗi shop):** trong **7 ngày** kể từ ngày nhận hàng.

### 1.3. Điều kiện khi đổi ý

Hàng phải còn mới, chưa dùng, còn nguyên bao bì và tem (nếu có), đủ phụ kiện và quà tặng kèm, và quý khách cung cấp được mã đơn hoặc hóa đơn / email xác nhận.

**Không nhận đổi trả vì đổi ý** với:

- Thức ăn, snack, sữa, thực phẩm chức năng **đã mở bao**.
- Đồ vệ sinh đã mở hoặc đã dùng (cát, sữa tắm, khay vệ sinh, dụng cụ dọn vệ sinh…).
- Hàng đã dùng, bẩn, rách, mất phụ kiện hoặc không còn bán lại được.
- Hàng đặt riêng, khắc tên, làm theo yêu cầu.
- Hàng tặng kèm hoặc hàng ghi rõ “không đổi trả” trên trang sản phẩm.

Shop hiện **không bán thú sống**. Nếu sau này có bán, sẽ có chính sách riêng.

### 1.4. Ai trả phí gửi hàng đổi trả

- Lỗi thuộc về shop hoặc nhà sản xuất, giao sai, hàng hư khi vận chuyển: **shop chịu** phí gửi trả và phí gửi hàng mới (nếu đổi).
- Đổi ý hoặc trường hợp khác do phía khách: **quý khách chịu** phí gửi trả. Nếu đổi sang món khác, phí gửi món mới tính như đơn hàng bình thường, trừ khi đơn được miễn phí giao hàng.

### 1.5. Cách làm

1. Liên hệ shop bằng điện thoại, Zalo hoặc email, nêu mã đơn, lý do, và gửi ảnh/video nếu hàng lỗi hoặc hư.
2. Shop phản hồi hướng xử lý (đổi món tương đương, gửi bù, hoặc hoàn tiền).
3. Quý khách gửi hàng lại theo hướng dẫn, hoặc phát cho nhân viên vận chuyển nếu shop hẹn lấy hàng.
4. Shop kiểm hàng rồi đổi mới hoặc hoàn tiền theo mục dưới.

### 1.6. Hoàn tiền

- Thời hạn: **7 ngày làm việc** sau khi shop nhận hàng trả và kiểm xong, nếu đủ điều kiện hoàn.
- Cách hoàn: ưu tiên hoàn cùng cách quý khách đã thanh toán (chuyển khoản / cổng thanh toán payOS). Đơn trả khi nhận hàng (COD) thì shop chuyển khoản theo số tài khoản quý khách cung cấp.
- Shop hoàn đúng số tiền hàng được trả. Phí giao hàng ban đầu: hoàn lại nếu lỗi thuộc shop; không hoàn nếu quý khách đổi ý.
- Nếu đổi sang món khác: chênh lệch quý khách bù thêm; nếu món mới rẻ hơn, shop hoàn phần chênh.

### 1.7. Bảo hành

- Thức ăn và hàng tiêu hao: không bảo hành theo tháng; nếu hỏng, hết hạn khi giao hoặc lỗi sản xuất thì đổi hoặc hoàn theo chính sách này.
- Phụ kiện có tem bảo hành của hãng: theo thời hạn và điều kiện của nhà sản xuất. Shop hỗ trợ liên hệ và xử lý trong thời hạn đó.""",
                "product_summary": "Đổi trả trong 7 ngày",
                "is_published": True,
                "sort_order": 1,
            },
            {
                "slug": "bao-mat",
                "title": "Chính sách bảo mật thông tin",
                "content": """Gâu Meo Shop tôn trọng thông tin cá nhân của quý khách. Chính sách này giải thích shop thu thập gì, dùng để làm gì, lưu bao lâu, ai được xem, và quý khách có quyền gì.

### 2.1. Shop thu thập những gì

Khi quý khách đặt hàng, tạo tài khoản, để lại email, hoặc liên hệ shop, shop có thể thu thập:

- Họ tên, số điện thoại, địa chỉ giao hàng, email.
- Nội dung đơn hàng và lịch sử mua hàng (sản phẩm, số tiền, hình thức thanh toán, trạng thái đơn, mã vận đơn).
- Thông tin tài khoản nếu quý khách đăng ký (email/số điện thoại đăng nhập, mật khẩu đã được mã hóa — shop không lưu mật khẩu dạng đọc được).
- Nội dung trao đổi khi quý khách liên hệ shop (tin nhắn, email).
- Dữ liệu kỹ thuật cơ bản khi truy cập website (địa chỉ IP, loại trình duyệt, cookie đăng nhập) để vận hành trang và bảo vệ tài khoản.

Shop **không** thu thập số thẻ ngân hàng. Thanh toán chuyển khoản / VietQR qua cổng **payOS** do đơn vị thanh toán xử lý.

### 2.2. Dùng để làm gì

- Nhận đơn, xác nhận, đóng gói, giao hàng và hỗ trợ sau bán.
- Thông báo tình trạng đơn (email hoặc trên trang theo dõi đơn `/track-order`), gồm đã xác nhận, đang giao, đã giao hoặc bị hủy.
- Tạo và quản lý tài khoản khách, nếu quý khách đăng ký.
- Xử lý thanh toán, đối soát, xuất hóa đơn (nếu có) và lưu chứng từ theo quy định kế toán, thuế.
- Ngăn gian lận, bảo vệ website và tài khoản.
- Cải thiện dịch vụ. Shop **chỉ gửi tin quảng cáo, khuyến mãi khi quý khách đồng ý**; quý khách có thể từ chối bất cứ lúc nào.

Shop **không bán** thông tin khách hàng.

### 2.3. Ai được xem thông tin

Chỉ những người cần cho việc xử lý đơn mới được xem, trong phạm vi cần thiết:

- Chủ shop và nhân viên được phân quyền.
- Đơn vị vận chuyển (ví dụ GHN, GHTK hoặc đơn vị khác trên vận đơn): tên, điện thoại, địa chỉ, thông tin hàng để giao.
- Cổng thanh toán **payOS**: thông tin cần thiết để tạo mã thanh toán và đối soát, không gồm dữ liệu thẻ do shop lưu.
- Nhà cung cấp dịch vụ gửi email (nếu shop dùng dịch vụ bên ngoài) để gửi thư đơn hàng.
- Công cụ báo đơn nội bộ cho chủ shop (Telegram): có thể gồm mã đơn và thông tin cần để xử lý đơn, không dùng để quảng cáo cho người khác.
- Cơ quan nhà nước có thẩm quyền khi pháp luật yêu cầu.

### 2.4. Lưu bao lâu

- Dữ liệu đơn hàng, thanh toán và chứng từ kế toán: lưu trong thời hạn pháp luật về kế toán, thuế yêu cầu (thường đến **10 năm** với chứng từ kế toán), sau đó xóa hoặc ẩn danh khi không còn cần.
- Tài khoản: giữ khi quý khách còn dùng. Nếu quý khách yêu cầu xóa tài khoản, shop xóa hoặc ẩn thông tin cá nhân, trừ phần pháp luật bắt buộc phải giữ.
- Dữ liệu dùng cho khuyến mãi: giữ đến khi quý khách rút đồng ý hoặc yêu cầu xóa.
- Cookie đăng nhập: hết hạn theo phiên hoặc khi quý khách đăng xuất / xóa cookie.

### 2.5. Cách shop bảo vệ

Shop dùng kết nối mã hóa (HTTPS), giới hạn quyền truy cập, lưu mật khẩu ở dạng mã hóa, và sao lưu có kiểm soát. Không hệ thống nào tuyệt đối an toàn; nếu xảy ra sự cố ảnh hưởng dữ liệu, shop sẽ thông báo theo quy định pháp luật và hướng dẫn quý khách các bước cần thiết.

### 2.6. Quyền của quý khách

Quý khách có quyền:

- Biết dữ liệu của mình được dùng thế nào (nội dung trang này).
- Xem và chỉnh sửa thông tin tài khoản trên website, hoặc yêu cầu shop chỉnh sửa.
- Yêu cầu shop cung cấp, xóa, hoặc hạn chế việc dùng dữ liệu; phản đối việc dùng dữ liệu cho quảng cáo.
- Rút lại đồng ý đã cho trước đó (ví dụ nhận tin khuyến mãi).
- Khiếu nại, tố cáo, khởi kiện theo pháp luật.

Một số yêu cầu xóa có thể chưa thực hiện ngay nếu shop còn phải giữ dữ liệu để giao hàng dở, đối soát, hóa đơn, hoặc theo yêu cầu của cơ quan nhà nước.

**Cách gửi yêu cầu:** đăng nhập tài khoản để xem/sửa thông tin sẵn có, hoặc liên hệ `[EMAIL]` / `[SỐ ĐIỆN THOẠI]`, nêu rõ yêu cầu và thông tin để shop xác định đúng người. Shop phản hồi trong **7 ngày làm việc**.

### 2.7. Khiếu nại về bảo mật

Quý khách gửi email tới `[EMAIL]` hoặc gọi `[SỐ ĐIỆN THOẠI]`. Shop xác nhận đã nhận trong **24 giờ** (ngày làm việc) và trao đổi hướng xử lý. Nếu không thống nhất, quý khách có thể gửi cơ quan nhà nước có thẩm quyền theo pháp luật bảo vệ dữ liệu cá nhân và bảo vệ người tiêu dùng.""",
                "product_summary": None,
                "is_published": True,
                "sort_order": 2,
            },
            {
                "slug": "giao-hang",
                "title": "Chính sách giao hàng và thanh toán",
                "content": """### 3.1. Phạm vi và cách giao

- Shop giao **toàn quốc** qua đơn vị vận chuyển (thường là GHN, GHTK hoặc đơn vị tương đương tại thời điểm gửi hàng).
- Thời gian giao dự kiến, kể từ khi đơn được xác nhận và bàn giao cho bên vận chuyển:
  - Nội thành, thành phố lớn: **2–4 ngày**.
  - Tỉnh, thành khác: **3–7 ngày**.
- Thời gian trên chưa gồm chủ nhật, ngày lễ, vùng xa, thời tiết xấu, hoặc lúc bên vận chuyển chậm. Thời gian cụ thể hiện trên vận đơn.
- Giờ nhận hàng phụ thuộc lịch của bên vận chuyển. Nếu giao nhiều lần không liên hệ được, đơn có thể hoàn về shop; lúc đó shop sẽ liên hệ quý khách để gửi lại (có thể phát sinh phí) hoặc hủy và hoàn tiền (nếu đã trả trước).

### 3.2. Phí giao hàng và miễn phí giao hàng

- Phí giao hàng tính theo quy tắc trên trang thanh toán (mức cố định và/hoặc theo cân nặng). Giá sản phẩm trên website là giá bán của món hàng, **chưa gồm phí giao**, trừ khi đơn được miễn phí giao hàng.
- Shop có thể miễn phí giao hàng theo khu vực và/hoặc theo giá trị đơn tối thiểu. Điều kiện cụ thể được cài trong trang quản trị và hiện rõ khi quý khách nhập địa chỉ thanh toán (ví dụ “Miễn phí giao hàng” hoặc “Mua thêm … để được miễn phí giao hàng”).
- Mã giảm giá miễn phí giao hàng không cộng chồng với quy tắc miễn phí theo khu vực, nếu cả hai cùng áp dụng thì quý khách hưởng một lần miễn phí.

### 3.3. Kiểm hàng khi nhận

- Quý khách nên kiểm **bên ngoài kiện**, số lượng kiện, và đối chiếu tên hàng trên phiếu trước khi ký nhận. Với đơn **trả tiền khi nhận hàng (COD)**, quý khách có thể yêu cầu mở kiện để xem đúng sản phẩm, đủ số lượng, bao bì còn nguyên, hàng không móp ướt vỡ — **không** bóc tem, không mở bao thức ăn hay đồ tiêu hao để dùng thử tại chỗ.
- Nếu sai hàng, thiếu hàng hoặc hư hỏng: quý khách có quyền **từ chối nhận**, ghi chú trên phiếu (nếu có), chụp ảnh kiện/hàng, và báo ngay cho shop.
- Nếu quý khách **từ chối nhận không vì lỗi hàng** (đổi ý tại cửa, không nghe máy nhiều lần dẫn đến hoàn, hoặc không thanh toán COD khi hàng đúng): shop có thể yêu cầu quý khách chịu phí gửi đi và gửi hoàn, và không hoàn phí giao (nếu có) của chiều gửi đi.

### 3.4. Theo dõi đơn

Sau khi bên vận chuyển lấy hàng, quý khách tra cứu tại trang **Theo dõi đơn** `/track-order` (mã đơn, điện thoại hoặc link trong email). Mã vận đơn cũng được gửi khi đơn chuyển sang trạng thái đang giao, nếu quý khách có email.

### 3.5. Cách thanh toán

Shop nhận hai cách:

1. **Trả tiền khi nhận hàng (COD):** quý khách trả cho nhân viên giao hàng bằng tiền mặt, đúng số tiền trên đơn (đã gồm phí giao, nếu có). Đơn COD cần được shop xác nhận; nếu quá thời hạn xác nhận, đơn có thể tự hủy và hàng được trả lại kho.
2. **Chuyển khoản / VietQR qua cổng payOS:** quý khách kiểm tra lại số tiền, nội dung và thông tin đơn trên màn hình thanh toán, rồi xác nhận trước khi trả. Đơn chờ thanh toán có thời hạn (hiện là **15 phút**); hết hạn mà chưa nhận đủ tiền thì đơn có thể hủy. Chỉ khi shop nhận đủ tiền, đơn mới được xác nhận.

Shop không yêu cầu quý khách chuyển khoản tới số tài khoản lạ ngoài luồng thanh toán trên website. Nếu có tin nhắn đáng ngờ, hãy gọi lại số điện thoại chính thức của shop.

### 3.6. Khi nào đơn được xác nhận và giao

- Đơn chuyển khoản: xác nhận khi nhận đủ tiền.
- Đơn COD: xác nhận khi shop chấp nhận đơn trên trang quản trị.
- Hàng được trừ kho khi shop bàn giao cho bên vận chuyển / bấm giao hàng. Trạng thái đơn được cập nhật trên web và gửi email nếu quý khách có email.

Hoàn tiền khi hủy hoặc trả hàng: xem [Chính sách đổi trả và hoàn tiền](/chinh-sach/doi-tra).""",
                "product_summary": "Giao 2–7 ngày",
                "is_published": True,
                "sort_order": 3,
            },
            {
                "slug": "lien-he",
                "title": "Liên hệ / thông tin người bán",
                "content": """### Gâu Meo Shop

Website bán thức ăn, phụ kiện và đồ dùng cho thú cưng tại [https://gaumeoshop.com](https://gaumeoshop.com).

| Thông tin | Nội dung |
| --- | --- |
| Tên chủ thể | `[TÊN CHỦ SHOP / TÊN HỘ KINH DOANH HOẶC CÔNG TY]` |
| Người đại diện (nếu là công ty) | `[TÊN NGƯỜI ĐẠI DIỆN THEO PHÁP LUẬT, hoặc xóa dòng này nếu là cá nhân/hộ]` |
| Địa chỉ | `[ĐỊA CHỈ TRỤ SỞ hoặc ĐỊA CHỈ CƯ TRÚ]` |
| Điện thoại | `[SỐ ĐIỆN THOẠI]` |
| Email | `[EMAIL]` |
| Zalo | `[SỐ ZALO hoặc “trùng số điện thoại”]` |
| Mã số thuế / giấy đăng ký | `[MÃ SỐ THUẾ của cá nhân hoặc hộ kinh doanh]` hoặc `[Số giấy chứng nhận đăng ký doanh nghiệp, ngày cấp, nơi cấp]` |
| Giờ liên hệ | `[VÍ DỤ: 8:00–21:00 hàng ngày]` |

### Khiếu nại, đổi trả, hỏi đơn

- Gọi hoặc nhắn `[SỐ ĐIỆN THOẠI]` / Zalo, hoặc gửi `[EMAIL]`. Nêu mã đơn và nội dung cần hỗ trợ.
- Tra cứu đơn tại `/track-order`.
- Shop xác nhận đã nhận trong **24 giờ** (ngày làm việc).
- Việc phổ biến (sai địa chỉ, hỏi vận đơn, đổi trả đủ điều kiện): dự kiến xử lý xong trong **3–7 ngày làm việc**, không kể thời gian bên vận chuyển đang chuyển hàng.
- Việc phức tạp hơn (hàng lỗi cần kiểm, hoàn tiền, tranh chấp): shop trao đổi mốc cụ thể khi nhận hồ sơ.

### Xác nhận website với cơ quan nhà nước

Sau khi hoàn tất thủ tục thông báo, shop sẽ gắn chứng nhận / logo dẫn tới trang xác nhận trên [online.gov.vn](https://online.gov.vn).""",
                "product_summary": None,
                "is_published": True,
                "sort_order": 4,
            },
        ],
    )


def downgrade():
    op.drop_table("policy_pages")
