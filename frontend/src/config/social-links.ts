// Cấu hình riêng từng bên. Đổi link trong đúng nhóm rồi build lại nextjs.
// Để chuỗi rỗng "" nếu muốn ẩn một kênh.
export type SocialChannel = "zalo" | "facebook" | "tiktok";
export type SocialScope = "shop" | "rescue";
export type SocialLinks = Record<SocialChannel, string>;

// Kênh của Shop: chỉ sửa nhóm này khi thay link bán hàng.
export const SHOP_SOCIAL_LINKS: SocialLinks = {
  zalo: "https://zalo.me/0363271035",
  facebook: "https://www.facebook.com/daq.03",
  tiktok: "https://www.tiktok.com/",
};

// Kênh của Trạm cứu hộ: độc lập với nhóm Shop bên trên.
export const RESCUE_SOCIAL_LINKS: SocialLinks = {
  zalo: "https://zalo.me/0363271035",
  facebook: "https://www.facebook.com/daq.03",
  tiktok: "https://www.tiktok.com/",
};

export const SOCIAL_LINKS_BY_SCOPE = {shop: SHOP_SOCIAL_LINKS, rescue: RESCUE_SOCIAL_LINKS};
export const SOCIAL_GROUPS: {id: SocialScope; label: string}[] = [
  {id: "shop", label: "Shop"}, {id: "rescue", label: "Trạm cứu hộ"},
];
export const SOCIAL_CHANNELS: {id: SocialChannel; label: string; description: string}[] = [
  {id: "zalo", label: "Zalo", description: "Trao đổi và nhận hỗ trợ"},
  {id: "facebook", label: "Facebook", description: "Kết nối và gửi lời nhắn"},
  {id: "tiktok", label: "TikTok", description: "Theo dõi video và những chia sẻ mới"},
];

export function socialScopeFromPath(pathname: string): SocialScope | null {
  const rescuePaths = ["/tram-cuu-ho", "/account/rescue", "/account/community", "/account/adoption-requests"];
  if (rescuePaths.some(path => pathname === path || pathname.startsWith(path + "/"))) return "rescue";
  const shopPaths = ["/shop", "/p", "/c", "/cart", "/checkout", "/track-order", "/account", "/search", "/catalog-filter"];
  if (shopPaths.some(path => pathname === path || pathname.startsWith(path + "/"))) return "shop";
  return null;
}
