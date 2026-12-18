"use client";

import Image from "next/image";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { api, type HomeBannerSettings } from "@/lib/api-client";
import { HomeBannerCarousel } from "./HomeBannerCarousel";
import { HOME_CATEGORIES } from "@/lib/catalog-navigation";
import { BRAND } from "@/lib/brand";

export default function HomePage({ banners, children }: { banners?: HomeBannerSettings; children: ReactNode }) {
  const hasBanners = banners?.enabled && banners.slides.some(slide => slide.is_active);
  const [rescueEnabled, setRescueEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    void api.communityConfig().then(config => setRescueEnabled(config.enabled)).catch(() => setRescueEnabled(false));
  }, []);
  return <div className="space-y-8 md:space-y-12">
    {hasBanners && banners ? <><h1 className="sr-only">{BRAND.name} — Chăm sóc và kết nối thú cưng</h1><HomeBannerCarousel settings={banners} /></> : <section className="grid items-center gap-7 md:grid-cols-2 md:gap-12">
      <div>
        <p className="text-sm font-semibold uppercase tracking-widest text-moss">Cùng {BRAND.name}</p>
        <h1 className="mt-4 font-display text-4xl leading-tight text-forest md:text-5xl">Một nơi dành cho<br />những người yêu thú cưng.</h1>
        <p className="mt-5 max-w-lg text-base leading-relaxed text-ink-muted">Chăm sóc người bạn nhỏ mỗi ngày, giúp bé tìm đường về nhà, hoặc mở lòng đón thêm một thành viên mới.</p>
      </div>
      <div className="relative aspect-[16/10] overflow-hidden rounded-3xl bg-surface">
        <Image src="/brand/hero-pets.jpg" alt="Những người bạn nhỏ" fill priority sizes="(max-width: 768px) 100vw, 560px" className="object-cover" />
      </div>
    </section>}
    {children}
    <section aria-label="Khám phá nền tảng" className="grid gap-5 md:grid-cols-2">
      <article className="flex flex-col rounded-2xl border border-line bg-surface p-4 md:px-6 md:py-5">
        <p className="text-sm font-medium text-moss">Kết nối những mái ấm</p>
        <h2 className="mt-1 font-display text-2xl text-forest">Trạm cứu hộ</h2>
        <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-muted">Cùng tìm thú cưng thất lạc và kết nối các bé đang cần người chăm sóc lâu dài.</p>
        {rescueEnabled ? <>
          <Link href="/tram-cuu-ho" className="mt-3 w-fit rounded-full bg-forest px-5 py-2 text-sm font-semibold text-white hover:bg-forest-deep">Khám phá Trạm cứu hộ <span aria-hidden="true">↗</span></Link>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-forest">
            <Link href="/tram-cuu-ho/bao-tin" className="hover:underline">Báo tin sự kiện</Link>
            <Link href="/tram-cuu-ho/dang-tin" className="hover:underline">Đăng tin</Link>
            <Link href="/tram-cuu-ho?post_type=adoption" className="hover:underline">Hồ sơ nhận nuôi</Link>
          </div>
        </> : <p role="status" className="mt-6 text-sm text-ink-muted">{rescueEnabled === null ? "Đang tải Trạm cứu hộ…" : "Trạm cứu hộ hiện chưa sẵn sàng. Bạn vui lòng quay lại sau."}</p>}
      </article>
      <article className="flex flex-col rounded-2xl border border-line bg-surface p-4 md:px-6 md:py-5">
        <p className="text-sm font-medium text-moss">Chăm sóc mỗi ngày</p>
        <h2 className="mt-1 font-display text-2xl text-forest">Shop</h2>
        <p className="mt-1 flex-1 text-sm leading-relaxed text-ink-muted">Tìm thức ăn, đồ dùng và phụ kiện phù hợp để thú cưng luôn khỏe mạnh, thoải mái bên bạn.</p>
        <Link href="/shop" className="mt-3 w-fit rounded-full bg-forest px-5 py-2 text-sm font-semibold text-white hover:bg-forest-deep">Khám phá Shop <span aria-hidden="true">↗</span></Link>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-forest">
          {HOME_CATEGORIES.map(category => <Link key={category.slug} href={`/c/${category.slug}`} className="hover:underline">{category.name}</Link>)}
          <Link href="/track-order" className="hover:underline">Tra cứu đơn hàng</Link>
        </div>
      </article>
    </section>
    <p className="text-center text-sm text-ink-muted">Một tài khoản để mua sắm, đăng tin và kết nối cộng đồng.</p>
  </div>;
}
