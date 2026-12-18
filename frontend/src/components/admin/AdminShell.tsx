"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type UserDto } from "@/lib/api-client";
import { BRAND } from "@/lib/brand";
import { useVisiblePolling } from "@/lib/use-visible-polling";
import { AdminUserContext } from "./AdminUserContext";
import { ShopAdminNav } from "./ShopAdminNav";
import { ADMIN_GROUPS, activeAdminHref, adminGroups, formatUserRoleLabel, isShopAdminPath, shopSectionForPath, sidebarAdminGroups } from "@/lib/admin-navigation";

export function AdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<UserDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingOrders, setPendingOrders] = useState(0);
  const [pendingAdoptions, setPendingAdoptions] = useState(0);

  useEffect(() => {
    setLoading(true);
    api
      .me()
      .then((res) => {
        setUser(res.user);
      })
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      window.location.replace("/login?next=/admin");
      return;
    }
    if (user?.role === "owner" && user.totp_enabled === false && pathname !== "/admin/settings") {
      window.location.replace("/admin/settings");
    }
  }, [user, pathname, loading]);

  async function logout() {
    try {
      await api.logout();
    } finally {
      window.location.href = "/login";
    }
  }

  const groups = adminGroups(user?.role, user?.staff_permissions);
  const navGroups = sidebarAdminGroups(user?.role, user?.staff_permissions);
  const canViewOrders = groups.some(group => group.links.some(link => link.href === "/admin/orders"));
  const canViewAdoptions = groups.some(group => group.links.some(link => link.href === "/admin/community/adoptions"));
  useVisiblePolling(user?.id ?? "", canViewOrders, 15000, async isCurrent => {
    const result = await api.adminPendingOrderCount();
    if (isCurrent()) setPendingOrders(result.pending_orders);
  });
  useVisiblePolling(user?.id ?? "", canViewAdoptions, 60000, async isCurrent => {
    try {
      const result = await api.adminPendingAdoptionCount();
      if (isCurrent()) setPendingAdoptions(result.pending > 0 ? result.pending : 0);
    } catch {
      if (isCurrent()) setPendingAdoptions(0);
    }
  });
  const activeHref = activeAdminHref(pathname, ADMIN_GROUPS);
  const activeShopSection = shopSectionForPath(pathname);
  const canViewPage = groups.some(group => group.links.some(link => link.href === activeHref));
  if (!loading && user && !groups.length) {
    return <main className="mx-auto max-w-xl p-8"><h1 className="text-2xl font-semibold">Bạn không có quyền truy cập quản trị.</h1><Link href="/account" className="mt-4 inline-block underline">Về tài khoản của tôi</Link></main>;
  }
  const navigation = navGroups.map(group => {
    const groupActive = group.label === "Shop"
      ? activeShopSection != null
      : group.links.some(link => link.href === activeHref);
    return <details key={`${group.label}:${pathname}`} open={group.label === "Điều hành" || groupActive || (pendingAdoptions > 0 && group.links.some(link => link.href === "/admin/community/adoptions"))} className="group mb-2 rounded-xl border border-transparent open:border-line open:bg-paper" >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-3 text-sm font-semibold text-forest hover:bg-forest/5 [&::-webkit-details-marker]:hidden"><span>{group.label}</span><span aria-hidden="true" className="text-xs transition group-open:rotate-180">⌄</span></summary>
      <ul className="space-y-1 px-1 pb-2">{group.links.map(item => {
        const active = group.label === "Shop"
          ? activeShopSection?.label === item.label
          : activeHref === item.href;
        return <li key={item.href}><Link href={item.href} onClick={() => setMobileOpen(false)} aria-current={active ? "page" : undefined}
          className={`block min-h-10 rounded-lg px-3 py-2.5 text-sm transition focus-visible:outline-2 focus-visible:outline-forest ${active ? "bg-forest font-semibold text-white" : "text-ink-muted hover:bg-forest/10 hover:text-forest"}`}>
          {item.label}
          {item.href === "/admin/orders" && pendingOrders > 0 && (
            <span className="ml-2 rounded-full bg-honey px-2 py-0.5 text-xs font-semibold text-ink"
              aria-label={`${pendingOrders} đơn đang chờ`}>{pendingOrders}</span>
          )}
          {item.href === "/admin/community/adoptions" && pendingAdoptions > 0 && (
            <span className="ml-2 rounded-full bg-danger px-2 py-0.5 text-xs font-semibold text-white"
              aria-label={`${pendingAdoptions} hồ sơ nhận nuôi chờ xem xét`}>{pendingAdoptions}</span>
          )}
        </Link></li>;
      })}</ul>
    </details>;
  });

  return (
    <AdminUserContext.Provider value={user}>
      <div className="flex min-h-screen">
        {/* Sidebar desktop */}
        <aside className="hidden w-64 shrink-0 flex-col overflow-hidden border-r border-line bg-surface md:sticky md:top-0 md:flex md:h-dvh md:self-start">
          <div className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-4">
            <span className="font-display text-xl text-forest">{BRAND.name} · Quản trị</span>
          </div>
          <nav aria-label="Điều hướng quản trị" className="min-h-0 flex-1 overflow-y-auto p-3">{navigation}<Link href="/" className="block px-3 py-2 text-sm text-forest hover:underline">Xem website ↗</Link></nav>
          <div className="shrink-0 border-t border-line p-4 text-xs text-ink-muted">
            {loading ? (
              "Đang tải…"
            ) : user ? (
              <div className="space-y-1">
                <p className="font-medium text-ink">{user.full_name}</p>
                <p className="break-all">{user.email ?? user.phone}</p>
                <p className="rounded-lg bg-forest/10 px-2.5 py-1 text-center font-medium leading-snug text-forest">
                  {formatUserRoleLabel(user)}
                </p>
                <button
                  type="button"
                  onClick={logout}
                  className="mt-2 text-left text-danger hover:underline"
                >
                  Đăng xuất
                </button>
              </div>
            ) : (
              <Link href="/login" className="text-forest hover:underline">
                Đăng nhập
              </Link>
            )}
          </div>
        </aside>

        {/* Mobile topbar */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-paper/90 px-4 py-3 backdrop-blur md:hidden">
            <span className="font-display text-lg text-forest">{BRAND.name} · Quản trị</span>
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              aria-expanded={mobileOpen}
              aria-controls="admin-mobile-navigation"
              className="rounded-sm border border-line px-3 py-1 text-sm"
            >
              {mobileOpen ? "Đóng" : "Menu"}
            </button>
          </header>
          {mobileOpen && (
            <nav id="admin-mobile-navigation" aria-label="Điều hướng quản trị" className="max-h-[75dvh] overflow-y-auto border-b border-line bg-surface px-4 py-3 md:hidden">{navigation}<Link href="/" className="block px-3 py-2 text-sm text-forest">Xem website ↗</Link><button onClick={logout} className="px-3 py-2 text-sm text-danger">Đăng xuất</button></nav>
          )}

          <main className="min-w-0 flex-1 p-4 md:p-6">{loading ? <p className="text-ink-muted" role="status">Đang tải khu vực làm việc…</p> : (canViewPage || (!!user && groups.length > 0 && !activeHref)) ? <>{isShopAdminPath(pathname) ? <ShopAdminNav /> : null}{children}</> : <div className="max-w-xl rounded-2xl border border-line bg-surface p-6"><h1 className="font-display text-2xl text-forest">Bạn chưa được cấp quyền cho khu vực này</h1><p className="mt-3 text-sm text-ink-muted">Liên hệ quản trị viên nếu bạn cần nhận thêm công việc.</p><Link href="/admin" className="mt-5 inline-block text-sm font-medium text-forest underline">Về tổng quan</Link></div>}</main>
          <footer className="flex flex-wrap gap-4 border-t border-line px-4 py-4 text-sm text-forest"><Link href="/">Trang chủ</Link><Link href="/shop">Cửa hàng</Link><Link href="/search">Tìm kiếm</Link><Link href="/cart">Giỏ hàng</Link><Link href="/tram-cuu-ho">Trạm cứu hộ</Link></footer>
        </div>
      </div>
    </AdminUserContext.Provider>
  );
}
