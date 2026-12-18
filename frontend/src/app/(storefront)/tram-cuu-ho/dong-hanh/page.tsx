import { siteOrigin } from "@/lib/seo";
import Link from "next/link";
import {RescueParticipation} from "@/components/rescue/RescueParticipation";
import {RESCUE_CONFIG} from "@/config/rescue";

export function generateMetadata() {
  const origin = siteOrigin();
  return origin ? { alternates: { canonical: `${origin}/tram-cuu-ho/dong-hanh` } } : {};
}

export default function JoinPage(){return <section className="mx-auto max-w-3xl space-y-5"><h1 className="font-display text-4xl text-forest">Đồng hành cùng trạm</h1><p className="leading-8 text-ink-muted">Bạn có thể trao đổi về chăm sóc tạm, vận chuyển hoặc gửi hiện vật phù hợp tại khu vực {RESCUE_CONFIG.area}. Trạm sẽ xác nhận nhu cầu, khả năng tiếp nhận và cách bàn giao trước khi bạn gửi.</p><div className="flex flex-wrap gap-3">{[["Zalo",RESCUE_CONFIG.contact.zalo],["Facebook",RESCUE_CONFIG.contact.facebook]].map(([label,href])=><a key={label} href={href} target="_blank" rel="noopener noreferrer" className="rounded-full bg-forest px-5 py-3 text-white">Trao đổi qua {label}</a>)}<Link href="/account/rescue#messages" className="rounded-full border border-line px-5 py-3 text-forest">Gửi lời nhắn cho quản trị viên</Link></div><RescueParticipation/></section>;}
