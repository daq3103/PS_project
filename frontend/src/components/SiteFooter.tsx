"use client";

import Image from "next/image";
import Link from "next/link";
import { SOCIAL_CHANNELS, SOCIAL_GROUPS, SOCIAL_LINKS_BY_SCOPE, socialScopeFromPath } from "@/config/social-links";
import { usePathname } from "next/navigation";
import { BRAND } from "@/lib/brand";
import { PolicyFooterLinks } from "./PolicyFooterLinks";
import { SocialIcon } from "./SocialIcon";

export function SiteFooter() {
  const scope = socialScopeFromPath(usePathname() ?? "/");
  const groups = scope ? SOCIAL_GROUPS.filter(group => group.id === scope) : SOCIAL_GROUPS;
  return <footer className="mt-auto border-t border-line bg-surface/80">
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 md:grid-cols-[1.3fr_.7fr_1fr_1fr] md:gap-10 md:px-6 md:py-12">
      <div><Link href="/" className="inline-flex items-center gap-3"><Image src="/brand/brand-mark.png?v=navy1" alt="" width={56} height={56} className="h-14 w-14 shrink-0 object-contain" /><span className="font-display text-2xl text-forest">{BRAND.name}</span></Link><p className="mt-4 max-w-xs text-sm leading-7 text-ink-muted">{BRAND.tagline}</p><p className="mt-2 max-w-xs text-sm leading-7 text-ink-muted">Một nơi để sẻ chia, chăm sóc và tìm mái ấm cho những người bạn nhỏ.</p></div>
      <nav aria-label="Khám phá Pet Home"><h2 className="text-sm font-semibold text-forest">Khám phá</h2><ul className="mt-4 space-y-3 text-sm text-ink-muted"><li><Link href="/" className="hover:text-forest hover:underline">Trang chủ</Link></li><li><Link href="/tram-cuu-ho" className="hover:text-forest hover:underline">Trạm cứu hộ</Link></li><li><Link href="/shop" className="hover:text-forest hover:underline">Shop thú cưng</Link></li><li><Link href="/account/support" className="hover:text-forest hover:underline">Hỗ trợ khách hàng</Link></li></ul></nav>
      <nav aria-label="Liên hệ và mạng xã hội"><h2 className="text-sm font-semibold text-forest">Liên hệ &amp; mạng xã hội</h2><p className="mt-3 text-sm leading-relaxed text-ink-muted">{scope === "shop" ? "Tư vấn sản phẩm, đơn hàng và ưu đãi của Shop." : scope === "rescue" ? "Kết nối và theo dõi hoạt động của Trạm cứu hộ." : "Chọn kênh của Shop hoặc Trạm cứu hộ."}</p>
        <div className="mt-4 space-y-4">{groups.map(group => <div key={group.id}><h3 className="text-sm font-semibold text-forest">{group.label}</h3><ul className="mt-2 flex flex-wrap gap-2">{SOCIAL_CHANNELS.filter(channel => Boolean(SOCIAL_LINKS_BY_SCOPE[group.id][channel.id])).map(channel => <li key={channel.id}><a href={SOCIAL_LINKS_BY_SCOPE[group.id][channel.id]} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-3 text-xs font-semibold text-ink transition hover:border-moss/50 hover:bg-paper"><SocialIcon channel={channel.id} compact />{channel.label}<span className="sr-only"> ({group.label}, mở trong tab mới)</span></a></li>)}</ul></div>)}</div>
      </nav>
      <PolicyFooterLinks />
    </div>
    <div className="border-t border-line/70"><div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 pb-24 pt-5 text-xs text-ink-muted sm:flex-row sm:justify-between md:px-6 md:pb-6 md:pr-44"><p>© {new Date().getFullYear()} {BRAND.name}.</p><p>Yêu thương thú cưng, kết nối cộng đồng.</p></div></div>
  </footer>;
}
