"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { api, type SiteThemeDto, type UserDto } from "@/lib/api-client";
import { BRAND } from "@/lib/brand";
import { DEFAULT_SEASONAL_KEY, isValidSeasonalKey, type SeasonalKey } from "@/lib/themes";
import { UserMenu } from "./UserMenu";

const RESCUE_LINKS = [
  { href: "/tram-cuu-ho/bao-tin", label: "Báo tin sự kiện", match: (path: string) => path.startsWith("/tram-cuu-ho/bao-tin") },
  { href: "/tram-cuu-ho/dang-tin", label: "Đăng tin", match: (path: string) => path.startsWith("/tram-cuu-ho/dang-tin") },
  { href: "/account/community", label: "Tin của tôi", match: (path: string) => path.startsWith("/account/community") },
  {
    href: "/tram-cuu-ho?post_type=adoption",
    label: "Hồ sơ nhận nuôi",
    match: (path: string, postType: string) =>
      (path === "/tram-cuu-ho" && postType === "adoption") || path.startsWith("/account/adoption-requests"),
  },
];

export function SiteHeader({
  initialSeasonalTheme = DEFAULT_SEASONAL_KEY,
  initialBannerText = null,
  initialBannerHref = null,
}: {
  initialSeasonalTheme?: string;
  initialBannerText?: string | null;
  initialBannerHref?: string | null;
} = {}) {
  return (
    <Suspense fallback={<div className="h-24 border-b border-line bg-paper md:h-32" />}>
      <HeaderContent
        initialSeasonalTheme={initialSeasonalTheme}
        initialBannerText={initialBannerText}
        initialBannerHref={initialBannerHref}
      />
    </Suspense>
  );
}

function bannerClassForSeason(season: SeasonalKey): string {
  if (season === "noel") return "bg-[#9e241b] text-white";
  if (season === "tet") return "bg-[#b91c1c] text-amber-50";
  if (season === "mid_autumn") return "bg-[#1e293b] text-amber-200";
  return "bg-forest text-white";
}

function seasonIcon(season: SeasonalKey): string {
  if (season === "noel") return "🎄";
  if (season === "tet") return "🧧";
  if (season === "mid_autumn") return "🏮";
  if (season === "paws") return "🐾";
  return "";
}

function HeaderContent({
  initialSeasonalTheme,
  initialBannerText,
  initialBannerHref,
}: {
  initialSeasonalTheme: string;
  initialBannerText: string | null;
  initialBannerHref: string | null;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const rescue = pathname.startsWith("/tram-cuu-ho") || pathname.startsWith("/account/community") || pathname.startsWith("/account/adoption-requests");
  const shop = ["/shop", "/search", "/cart", "/checkout", "/track-order", "/p", "/c", "/account/orders", "/account/addresses"].some(path => pathname === path || pathname.startsWith(`${path}/`));
  const [user, setUser] = useState<UserDto | null>(null);
  const [cartCount, setCartCount] = useState(0);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(pathname === "/search");
  const [communityEnabled, setCommunityEnabled] = useState(true);
  const [shopLinks, setShopLinks] = useState<{href: string; label: string}[]>([{href: "/shop", label: "Khám phá shop"}, {href: "/search", label: "Tìm sản phẩm"}, {href: "/track-order", label: "Tra cứu đơn hàng"}]);
  const [seasonalTheme, setSeasonalTheme] = useState<SeasonalKey>(
    isValidSeasonalKey(initialSeasonalTheme) ? initialSeasonalTheme : DEFAULT_SEASONAL_KEY,
  );
  const [bannerText, setBannerText] = useState(initialBannerText?.trim() ?? "");
  const [bannerHref, setBannerHref] = useState(initialBannerHref?.trim() ?? "");
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const syncHeight = () => {
      document.documentElement.style.setProperty("--site-header-height", `${el.offsetHeight}px`);
    };
    syncHeight();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(syncHeight);
    observer.observe(el);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--site-header-height");
    };
  }, []);

  useEffect(() => {
    const onTheme = (event: Event) => {
      const detail = (event as CustomEvent<SiteThemeDto>).detail;
      if (!detail) return;
      setSeasonalTheme(
        isValidSeasonalKey(detail.seasonal_theme) ? detail.seasonal_theme : DEFAULT_SEASONAL_KEY,
      );
      setBannerText((detail.seasonal_banner_text ?? "").trim());
      setBannerHref((detail.seasonal_banner_href ?? "").trim());
    };
    window.addEventListener("pethome:theme", onTheme);
    return () => window.removeEventListener("pethome:theme", onTheme);
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(pathname === "/login" && me.user?.role === "owner" && me.user.totp_enabled && !me.admin_verified ? null : me.user);
      try { setCartCount((await api.getCart()).item_count); } catch { setCartCount(0); }
    } catch { setUser(null); setCartCount(0); }
    finally { setReady(true); }
  }, [pathname]);

  useEffect(() => { void refreshSession(); }, [pathname, refreshSession]);
  useEffect(() => {
    void api.communityConfig().then(config => setCommunityEnabled(config.enabled)).catch(() => setCommunityEnabled(false));
    const refreshNavigation = () => void api.shopNavigation().then(items => setShopLinks(items.map(({href, label}) => ({href, label})))).catch(() => {});
    refreshNavigation();
    window.addEventListener("pethome:navigation", refreshNavigation);
    return () => window.removeEventListener("pethome:navigation", refreshNavigation);
  }, []);
  useEffect(() => {
    const onAuth = () => void refreshSession();
    window.addEventListener("petshop:auth", onAuth);
    return () => window.removeEventListener("petshop:auth", onAuth);
  }, [refreshSession]);
  useEffect(() => {
    setMenuOpen(false);
    if (pathname !== "/search") setSearchOpen(false);
  }, [pathname, query]);
  useEffect(() => {
    const onCart = (event: Event) => setCartCount((event as CustomEvent<{ item_count: number }>).detail.item_count);
    window.addEventListener("petshop:cart", onCart);
    return () => window.removeEventListener("petshop:cart", onCart);
  }, []);

  const currentPostType = searchParams.get("post_type") ?? "";
  const rescueLinks = RESCUE_LINKS.map(link => ({
    href: link.href,
    label: link.label,
    active: link.match(pathname, currentPostType),
  }));
  const links = rescue ? rescueLinks : shopLinks.map(link => ({ ...link, active: pathname === link.href }));
  const sectorClass = (active: boolean) => `flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition md:flex-none md:gap-2 md:px-5 md:py-2.5 md:text-sm ${active ? "bg-forest text-white shadow-sm" : "text-ink-muted hover:bg-forest/10 hover:text-forest"}`;
  const badgeIcon = seasonIcon(seasonalTheme);

  return (
    <header ref={headerRef} className="sticky top-0 z-40 border-b border-line bg-paper/95 backdrop-blur-md">
      {bannerText && (
        <div className={`px-3 py-1 text-center text-[11px] font-medium leading-snug md:px-4 md:py-1.5 md:text-xs ${bannerClassForSeason(seasonalTheme)}`}>
          {bannerHref ? (
            <Link href={bannerHref} className="inline-flex max-w-full items-center gap-1.5 hover:underline">
              {badgeIcon ? <span aria-hidden="true" className="shrink-0">{badgeIcon}</span> : null}
              <span className="truncate md:whitespace-normal">{bannerText}</span>
              <span aria-hidden="true" className="shrink-0">→</span>
            </Link>
          ) : (
            <span className="inline-flex max-w-full items-center gap-1.5">
              {badgeIcon ? <span aria-hidden="true" className="shrink-0">{badgeIcon}</span> : null}
              <span className="truncate md:whitespace-normal">{bannerText}</span>
            </span>
          )}
        </div>
      )}
      <div className="mx-auto grid max-w-6xl grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 px-3 py-2 md:grid-cols-[1fr_auto_1fr] md:gap-x-4 md:gap-y-3 md:px-6 md:py-3">
        <Link href="/" aria-label={`${BRAND.name} — Trang chủ`} className="flex w-fit items-center gap-2">
          <Image src="/brand/brand-mark.png?v=navy1" alt="" width={52} height={52} className="h-9 w-9 shrink-0 object-contain md:h-14 md:w-14" />
          <span className="font-display text-lg font-semibold tracking-tight text-forest md:text-2xl">{BRAND.name}</span>
        </Link>
        <nav aria-label="Khu vực chính" className="col-span-2 row-start-2 flex rounded-full border border-line bg-surface p-0.5 md:col-span-1 md:col-start-2 md:row-start-1 md:p-1">
          {communityEnabled && <Link href="/tram-cuu-ho" aria-current={rescue ? "true" : undefined} className={sectorClass(rescue)}><SectorIcon rescue />Trạm cứu hộ</Link>}
          <Link href="/shop" aria-current={shop ? "true" : undefined} className={sectorClass(shop)}><SectorIcon />Shop</Link>
        </nav>
        <div className="col-start-2 row-start-1 flex min-w-0 items-center justify-end gap-1.5 md:col-start-3 md:gap-2">
          {/* Mobile quick search + cart so shoppers don't need extra rows or unprompted login */}
          {(rescue || shop) ? (
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              aria-expanded={searchOpen}
              aria-label={searchOpen ? "Đóng tìm kiếm" : "Mở tìm kiếm"}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-forest transition hover:border-forest/40 md:hidden"
            >
              <SearchIcon />
            </button>
          ) : (
            <Link
              href="/search"
              aria-label="Tìm sản phẩm"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-forest transition hover:border-forest/40 md:hidden"
            >
              <SearchIcon />
            </Link>
          )}
          {!rescue && (
            <Link
              href="/cart"
              aria-label={`Giỏ hàng${cartCount > 0 ? ` (${cartCount})` : ""}`}
              className="inline-flex h-9 items-center gap-1 rounded-full bg-forest px-3 text-xs font-semibold text-white transition hover:bg-forest-deep md:hidden"
            >
              <CartIcon />
              <span>{cartCount > 0 ? cartCount : "Giỏ"}</span>
            </Link>
          )}
          {!ready ? (
            <span className="hidden h-9 w-24 animate-pulse rounded-full bg-forest/10 md:inline-block" />
          ) : user ? (
            <UserMenu user={user} communityEnabled={communityEnabled} />
          ) : (
            <>
              <Link href="/register" className="hidden rounded-full px-3 py-2 text-sm font-medium text-forest lg:block">Đăng ký</Link>
              <Link href="/login" className="hidden rounded-full border border-forest/30 px-4 py-2 text-sm font-semibold text-forest transition hover:bg-forest/10 md:inline-flex">Đăng nhập</Link>
            </>
          )}
        </div>
      </div>
      {(rescue || shop) && <>
      <div className="border-t border-line/60 bg-surface/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-3 px-3 md:px-6">
          <button type="button" aria-expanded={menuOpen} aria-controls="section-navigation" onClick={() => setMenuOpen(v => !v)} className="flex items-center gap-2 py-2 text-xs font-medium text-forest md:py-3 md:text-sm lg:hidden">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={menuOpen ? "m6 6 12 12M6 18 18 6" : "M4 6h16M4 12h16M4 18h16"} /></svg>
            {rescue ? "Khám phá cứu hộ" : "Danh mục shop"}
          </button>
          {rescue ? (
            <Link href="/tram-cuu-ho/dang-tin" className="my-1.5 rounded-full bg-forest px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-forest-deep md:hidden">Đăng tin</Link>
          ) : (
            <Link href="/track-order" className="py-2 text-xs font-medium text-ink-muted hover:text-forest md:hidden">Tra cứu đơn</Link>
          )}
          <nav id="section-navigation" aria-label={rescue ? "Menu Trạm cứu hộ" : "Menu Shop"} onKeyDown={event => { if (event.key === "Escape") { setMenuOpen(false); document.querySelector<HTMLButtonElement>('[aria-controls="section-navigation"]')?.focus(); } }} className={`${menuOpen ? "flex" : "hidden"} order-3 w-full flex-col gap-1 border-t border-line py-2 text-sm lg:order-none lg:flex lg:w-auto lg:max-w-3xl lg:flex-row lg:overflow-x-auto lg:border-0`}>
            {links.map(link => <Link key={link.label} href={link.href} onClick={() => setMenuOpen(false)} aria-current={link.active ? "page" : undefined} className={`rounded-full px-3 py-2 transition ${link.active ? "bg-forest/10 font-semibold text-forest" : "text-ink-muted hover:bg-forest/5 hover:text-forest"}`}>{link.label}</Link>)}
            {ready && !user && (
              <Link href="/login" onClick={() => setMenuOpen(false)} className="mt-1 border-t border-line/60 px-3 pt-2.5 pb-1 text-sm font-medium text-forest md:hidden">
                Đăng nhập / Tài khoản →
              </Link>
            )}
          </nav>
          {rescue ? <Link href="/tram-cuu-ho/dang-tin" className="my-2 hidden rounded-full bg-forest px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest-deep md:inline-flex">Đăng tin</Link> : <Link href="/cart" className="my-2 hidden rounded-full bg-forest px-4 py-2 text-sm font-semibold text-white transition hover:bg-forest-deep md:inline-flex">Giỏ hàng{cartCount > 0 ? ` (${cartCount})` : ""}</Link>}
        </div>
      </div>
      <form action={rescue ? "/tram-cuu-ho" : "/search"} method="get" role="search" className={`${searchOpen || pathname === "/search" ? "flex" : "hidden"} mx-auto max-w-6xl items-center gap-2 px-3 py-2 md:flex md:px-6 md:pb-3 md:pt-0`}>
        <input aria-label={rescue ? "Tìm tin cứu hộ" : "Tìm sản phẩm"} name="q" type="search" placeholder={rescue ? "Tìm tin cứu hộ…" : "Tìm sản phẩm…"} className="min-w-0 flex-1 rounded-full border border-line bg-surface px-4 py-2 text-sm" />
        <button className="shrink-0 rounded-full border border-forest px-4 py-2 text-sm text-forest">Tìm kiếm</button>
        {rescue && <Link href="/cart" className="shrink-0 text-sm text-forest underline">Giỏ hàng</Link>}
      </form>
      </>}
    </header>
  );
}

function SectorIcon({ rescue = false }: { rescue?: boolean }) {
  return <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{rescue ? <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" /> : <><path d="M3 9h18l-2-6H5L3 9ZM5 9v12h14V9M9 21v-7h6v7" /><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" /></>}</svg>;
}

function SearchIcon() {
  return <svg aria-hidden="true" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
}

function CartIcon() {
  return <svg aria-hidden="true" className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="20" r="1.5" /><circle cx="18" cy="20" r="1.5" /><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 1.9-1.5L22 8H6" /></svg>;
}
