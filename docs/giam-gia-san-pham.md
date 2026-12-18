# Giá gốc và giá bán hiện tại

Vào Quản trị → Sản phẩm → Sửa → Biến thể → Sửa. Giá bán hiện tại là giá khách thực trả trước mã giảm giá/phí giao hàng. Giá gốc là giá so sánh để hiển thị gạch ngang; giá gốc cao hơn giá bán mới có nhãn giảm. Ví dụ giá gốc 100.000đ, giá bán hiện tại 80.000đ thì hiển thị -20%. Để trống giá gốc hoặc đặt bằng giá bán để bỏ nhãn. Có các ô tương tự khi thêm sản phẩm/biến thể mới.

Phần trăm tự tính theo từng biến thể, lấy phần nguyên để không báo mức giảm cao hơn thực tế; dưới 1% hiển thị “Giảm <1%”. Thẻ sản phẩm hiện giá thấp nhất trong các biến thể đang bán, dùng đúng giá gốc của biến thể đó, không ghép giá giữa các loại. Nhãn nằm trong góc trên bên trái ảnh. Trang chi tiết thay giá gốc/giá bán/nhãn theo loại khách chọn, và giữ giá gốc khi làm mới tồn kho. Sản phẩm không giảm không có giá gạch ngang hay nhãn.

Backend có sẵn compare_at_price nên không cần migration. Giá bán vẫn dùng trường price hiện tại, không trừ phần trăm lần nữa khi thanh toán. Backend chặn giá gốc thấp hơn giá bán, kể cả PATCH chỉ đổi một trường. Giỏ hàng và báo giá tính lại giá bán ở backend; đơn đã đặt giữ nguyên giá chụp trong đơn.

Triển khai:

```bash
docker compose up -d --build --no-deps fastapi-api nextjs
```
