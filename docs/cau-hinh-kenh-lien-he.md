# Kênh liên hệ riêng cho Shop và Trạm cứu hộ

Chỉnh file frontend/src/config/social-links.ts:

- SHOP_SOCIAL_LINKS: Zalo, Facebook, TikTok của bên Shop.
- RESCUE_SOCIAL_LINKS: Zalo, Facebook, TikTok của bên Trạm cứu hộ.

Hai nhóm được viết riêng; sửa link trong một nhóm không thay đổi nhóm còn lại. Theo yêu cầu hiện tại, giữ nguyên Zalo 0363271035 và Facebook daq.03 cho cả hai bên. TikTok đang giữ URL https://www.tiktok.com/; khi có kênh chính thức hãy thay bằng link tài khoản (ví dụ https://www.tiktok.com/@ten-kenh).

Ví dụ cấu hình riêng Shop:

```ts
export const SHOP_SOCIAL_LINKS: SocialLinks = {
  zalo: "https://zalo.me/SO_DIEN_THOAI_SHOP",
  facebook: "https://www.facebook.com/TRANG_SHOP",
  tiktok: "https://www.tiktok.com/@KENH_SHOP",
};
```

Sửa tương tự bên RESCUE_SOCIAL_LINKS nếu thay kênh của Trạm. Dùng đường dẫn HTTPS đầy đủ. Để chuỗi rỗng "" để ẩn riêng một kênh. Không cần sửa SocialIcon hay từng trang.

Sau khi sửa file trên máy chủ:

```bash
docker compose up -d --build --no-deps nextjs
```

Hộp liên hệ có hai tab Shop / Trạm cứu hộ, mỗi tab gồm Zalo, Facebook và TikTok (không lặp Facebook trong hai nhóm Liên hệ/Mạng xã hội cũ). Mở trang Shop/sản phẩm/giỏ/đặt hàng/tài khoản thì mặc định chọn Shop; mở /tram-cuu-ho thì mặc định chọn Trạm. Người dùng vẫn chọn bên còn lại qua tab. Footer cũng dùng đúng nhóm theo trang, còn trang chủ hiển thị cả hai nhóm. Trang báo tin cứu hộ chỉ dùng RESCUE_SOCIAL_LINKS.

Đây là cấu hình trong mã nguồn; chưa có form chỉnh các link này trong quản trị. Không thay các số điện thoại/kênh liên lạc cá nhân trong bài đăng của người dùng.
