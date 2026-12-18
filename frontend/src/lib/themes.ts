export type ThemeKey = "forest" | "ocean" | "navy" | "teal" | "terracotta" | "plum";
export type SeasonalKey = "none" | "paws" | "noel" | "tet" | "mid_autumn";

export type SiteThemeOption = {
  key: ThemeKey;
  name: string;
  note: string;
  primary: string;
  deep: string;
  accent: string;
  paper: string;
};

export type SeasonalThemeOption = {
  key: SeasonalKey;
  name: string;
  icon: string;
  note: string;
  accent: string;
  bgTint: string;
  suggestedBannerText: string;
  suggestedBannerHref: string;
};

export const DEFAULT_THEME_KEY: ThemeKey = "forest";
export const DEFAULT_SEASONAL_KEY: SeasonalKey = "none";

export const SITE_THEMES: SiteThemeOption[] = [
  {
    key: "forest",
    name: "Xanh rừng (Mặc định)",
    note: "Tươi mát, gần gũi thiên nhiên",
    primary: "#1a4535",
    deep: "#123228",
    accent: "#3a6b54",
    paper: "#f2f5f1",
  },
  {
    key: "ocean",
    name: "Xanh nước biển",
    note: "Sáng rõ, hiện đại, dễ nhìn",
    primary: "#0e6ba8",
    deep: "#094f7d",
    accent: "#2d8bc7",
    paper: "#f0f6fa",
  },
  {
    key: "navy",
    name: "Xanh Navy",
    note: "Chuyên nghiệp, đậm nét, sang trọng",
    primary: "#1b365d",
    deep: "#112440",
    accent: "#365a8c",
    paper: "#f2f4f8",
  },
  {
    key: "teal",
    name: "Xanh ngọc bích",
    note: "Dịu mắt, cân bằng, tinh tế",
    primary: "#0f6b66",
    deep: "#0a4e4a",
    accent: "#2b8d87",
    paper: "#f0f7f6",
  },
  {
    key: "terracotta",
    name: "Cam đất ấm",
    note: "Ấm áp, thân thiện, nổi bật",
    primary: "#9c4a2d",
    deep: "#78351e",
    accent: "#bf6b4a",
    paper: "#faf4f0",
  },
  {
    key: "plum",
    name: "Tím mận",
    note: "Cá tính, nhẹ nhàng, khác biệt",
    primary: "#5b2c6f",
    deep: "#401d50",
    accent: "#7d4894",
    paper: "#f7f3f9",
  },
];

export const SEASONAL_THEMES: SeasonalThemeOption[] = [
  {
    key: "none",
    name: "Không trang trí",
    icon: "✨",
    note: "Nền giấy tối giản mặc định",
    accent: "#5a6a62",
    bgTint: "#f2f5f1",
    suggestedBannerText: "",
    suggestedBannerHref: "/shop",
  },
  {
    key: "paws",
    name: "Dấu chân thú cưng",
    icon: "🐾",
    note: "Họa tiết dấu chân & xương mờ nhẹ 2 bên lề",
    accent: "#3a6b54",
    bgTint: "#eef4ef",
    suggestedBannerText: "Ưu đãi đồ dùng & phụ kiện cho chó mèo — Giao nhanh toàn quốc",
    suggestedBannerHref: "/shop",
  },
  {
    key: "noel",
    name: "Giáng sinh / Noel",
    icon: "🎄",
    note: "Tuyết rơi nhẹ, cành thông & chuông góc 2 bên",
    accent: "#b42318",
    bgTint: "#eff6fa",
    suggestedBannerText: "Giáng sinh an lành — Quà xinh & phụ kiện ấm áp cho các bé",
    suggestedBannerHref: "/shop",
  },
  {
    key: "tet",
    name: "Tết Nguyên Đán",
    icon: "🧧",
    note: "Cành mai / đào, đèn lồng đung đưa & hoa rơi",
    accent: "#c81e1e",
    bgTint: "#fdf6ec",
    suggestedBannerText: "Chúc mừng năm mới — Diện Tết xinh cho bé cùng ưu đãi đầu xuân",
    suggestedBannerHref: "/shop",
  },
  {
    key: "mid_autumn",
    name: "Trung thu",
    icon: "🏮",
    note: "Trăng tròn, đèn lồng & ánh sao lấp lánh",
    accent: "#b45309",
    bgTint: "#f8f4ea",
    suggestedBannerText: "Đêm hội Trăng Rằm — Ghé shop chọn quà cho boss nhỏ nhé",
    suggestedBannerHref: "/shop",
  },
];

export function isValidThemeKey(value: string | null | undefined): value is ThemeKey {
  return SITE_THEMES.some((t) => t.key === value);
}

export function isValidSeasonalKey(value: string | null | undefined): value is SeasonalKey {
  return SEASONAL_THEMES.some((t) => t.key === value);
}
