type AdminLink = {
  href: string;
  label: string;
  permissions?: string[];
  ownerOnly?: boolean;
  hiddenInNav?: boolean;
};
type AdminGroup = { label: string; description: string; links: AdminLink[] };

export const PERMISSION_DISPLAY_ORDER = [
  "platform_manage",
  "warehouse",
  "customer_support",
  "rescue_manage",
  "rescue_care",
  "rescue_finance",
] as const;

export const STAFF_PERMISSION_LABELS: Record<string, string> = {
  warehouse: "Quản lý sản phẩm - kho",
  customer_support: "Chăm sóc khách hàng",
  rescue_manage: "Quản lý trạm cứu hộ",
  rescue_care: "Chăm sóc cứu hộ",
  rescue_finance: "Tài chính cứu hộ",
  platform_manage: "Quản lý nền tảng",
};

export function formatUserRoleLabel(
  user?: { role?: string; staff_permissions?: string[] } | null,
): string {
  if (!user) return "";
  if (user.role === "owner") return "Quản trị viên";
  const perms = user.staff_permissions ?? [];
  const matched = PERMISSION_DISPLAY_ORDER.filter((p) => perms.includes(p))
    .map((p) => STAFF_PERMISSION_LABELS[p])
    .filter(Boolean);
  if (matched.length > 0) return matched.join(" · ");
  if (user.role === "warehouse_staff") return STAFF_PERMISSION_LABELS.warehouse;
  if (user.role === "cskh_staff") return STAFF_PERMISSION_LABELS.customer_support;
  return "Thành viên";
}

/** 4 nhóm công việc chính của Shop (Sidebar chỉ hiện 4 mục này, trang con dùng 1 hàng tab). */
export const SHOP_SECTIONS: AdminGroup[] = [
  {
    label: "Xử lý đơn hàng",
    description: "Xác nhận đơn, giao vận chuyển, hoàn thành đơn và tra cứu giao dịch.",
    links: [
      { href: "/admin/orders", label: "Luồng đơn hàng", permissions: ["warehouse", "customer_support"] },
      { href: "/admin/operations", label: "Giao dịch & đối soát", permissions: ["warehouse", "customer_support"] },
      { href: "/admin/shop/transactions", label: "Lịch sử giao dịch", permissions: ["warehouse", "customer_support"], hiddenInNav: true },
    ],
  },
  {
    label: "Hàng hóa & Kho",
    description: "Sản phẩm, combo, tồn kho theo lô và danh mục bán hàng.",
    links: [
      { href: "/admin/products", label: "Sản phẩm & giá", permissions: ["warehouse"] },
      { href: "/admin/shop/combos", label: "Combo", permissions: ["warehouse"] },
      { href: "/admin/inventory-lots", label: "Kho & lô hàng", permissions: ["warehouse"] },
      { href: "/admin/categories", label: "Danh mục", permissions: ["warehouse"] },
    ],
  },
  {
    label: "Thiết lập cửa hàng",
    description: "Phần ít đổi: phí giao hàng, khuyến mãi, banner, menu và chính sách.",
    links: [
      { href: "/admin/shop/shipping", label: "Phí giao hàng", permissions: ["warehouse"] },
      { href: "/admin/promotions", label: "Mã khuyến mãi", permissions: ["warehouse"] },
      { href: "/admin/banners", label: "Banner trang chủ", permissions: ["warehouse"] },
      { href: "/admin/shop/menu", label: "Menu Shop", permissions: ["warehouse"] },
      { href: "/admin/shop/policies", label: "Chính sách", ownerOnly: true },
    ],
  },
  {
    label: "Doanh thu & Báo cáo",
    description: "Tổng quan hôm nay và báo cáo bán hàng theo khoảng ngày.",
    links: [
      { href: "/admin/shop", label: "Tổng quan & báo cáo", permissions: ["warehouse", "customer_support"] },
      { href: "/admin/reports", label: "Báo cáo bán hàng", permissions: ["warehouse"], hiddenInNav: true },
    ],
  },
];

const SHOP_LINKS: AdminLink[] = SHOP_SECTIONS.flatMap(section => section.links);

export const ADMIN_GROUPS: AdminGroup[] = [
  { label: "Điều hành", description: "Nắm tình hình chung và các việc cần ưu tiên.", links: [
    { href: "/admin", label: "Tổng quan" },
  ] },
  { label: "Trạm cứu hộ", description: "Duyệt tin, đăng nhận nuôi và xử lý hồ sơ.", links: [
    { href: "/admin/community", label: "Duyệt tin", permissions: ["rescue_manage"] },
    { href: "/admin/community/new", label: "Đăng tin nhận nuôi", permissions: ["rescue_manage"] },
    { href: "/admin/community/adoptions", label: "Hồ sơ nhận nuôi", permissions: ["rescue_manage"] },
    { href: "/admin/community/metrics", label: "Theo dõi", permissions: ["rescue_manage"] },
  ] },
  {
    label: "Shop",
    description: "Xử lý đơn hàng, hàng hóa & kho, thiết lập cửa hàng và báo cáo.",
    links: SHOP_LINKS,
  },
  { label: "Chăm sóc khách hàng", description: "Tiếp nhận hỗ trợ và phản hồi khách mua hàng.", links: [
    { href: "/admin/support", label: "Yêu cầu hỗ trợ", permissions: ["customer_support"] },
    { href: "/admin/reviews", label: "Đánh giá sản phẩm", permissions: ["customer_support"] },
  ] },
  { label: "Hệ thống", description: "Theo dõi hoạt động website, bảo mật và phân quyền.", links: [
    { href: "/admin/analytics", label: "Truy cập & hiệu năng", ownerOnly: true },
    { href: "/admin/staff", label: "Phân quyền quản lý", ownerOnly: true },
    { href: "/admin/settings", label: "Cài đặt & giao diện", ownerOnly: true },
  ] },
];

function isAllowedLink(link: AdminLink, role?: string, permissions: string[] = []) {
  if (role === "owner") return true;
  if (link.ownerOnly) return false;
  if (!link.permissions) return true;
  return link.permissions.some(p => permissions.includes(p));
}

export function adminGroups(role?: string, permissions: string[] = []) {
  if (role !== "owner" && (!["warehouse_staff", "cskh_staff"].includes(role ?? "") || !permissions.some(p => p in STAFF_PERMISSION_LABELS))) return [];
  return ADMIN_GROUPS.map(group => ({
    ...group,
    links: group.links.filter(link => isAllowedLink(link, role, permissions)),
  })).filter(group => group.links.length > 0);
}

/** Sidebar rút gọn: mục Shop chỉ hiển thị 4 nhóm công việc chính thay vì 13 trang con. */
export function sidebarAdminGroups(role?: string, permissions: string[] = []) {
  const full = adminGroups(role, permissions);
  return full.map(group => {
    if (group.label !== "Shop") return group;
    const sectionLinks: AdminLink[] = SHOP_SECTIONS.map(section => {
      const visible = section.links.filter(link => !link.hiddenInNav && isAllowedLink(link, role, permissions));
      if (!visible.length) return null;
      return { href: visible[0].href, label: section.label };
    }).filter((item): item is AdminLink => item !== null);
    return { ...group, links: sectionLinks };
  }).filter(group => group.links.length > 0);
}

export function canManagePlatform(user?: { role?: string; staff_permissions?: string[] } | null) {
  return user?.role === "owner" || (["warehouse_staff", "cskh_staff"].includes(user?.role ?? "") && user?.staff_permissions?.includes("platform_manage") === true);
}

/** Sản phẩm, danh mục, menu, banner — nhân viên kho vận hành hàng ngày. */
export function canManageShopCatalog(user?: { role?: string; staff_permissions?: string[] } | null) {
  if (!user) return false;
  if (user.role === "owner") return true;
  if (canManagePlatform(user)) return true;
  return user.role === "warehouse_staff" && user.staff_permissions?.includes("warehouse") === true;
}

// Match the most specific visible route, including nested detail pages.
export function activeAdminHref(pathname: string, groups: ReturnType<typeof adminGroups> | AdminGroup[]) {
  return groups.flatMap(group => group.links).filter(link => pathname === link.href || (link.href !== "/admin" && pathname.startsWith(`${link.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

export function shopSectionForPath(pathname: string) {
  let best: { section: AdminGroup; href: string } | null = null;
  for (const section of SHOP_SECTIONS) {
    for (const link of section.links) {
      const matched = pathname === link.href || (link.href !== "/admin/shop" && pathname.startsWith(`${link.href}/`));
      if (!matched) continue;
      if (!best || link.href.length > best.href.length) best = { section, href: link.href };
    }
  }
  return best?.section ?? null;
}

export function isShopAdminPath(pathname: string) {
  return shopSectionForPath(pathname) != null;
}
