import { siteOrigin } from "@/lib/seo";
import {TransparencyHistory} from "@/components/rescue/TransparencyHistory";
import {api} from "@/lib/api-client";
import {formatVnd} from "@/lib/format";

export function generateMetadata() {
  const origin = siteOrigin();
  return origin ? { alternates: { canonical: `${origin}/tram-cuu-ho/minh-bach` } } : {};
}

export const revalidate = 60;
export default async function TransparencyPage(){let reports:{fund_id:string;title:string;purpose:string;surplus_policy:string;as_of:string;proofs?:{url:string}[];[key:string]:unknown}[]=[];let failed=false;try{reports=await api.rescueRequest<typeof reports>("rescue/transparency");}catch{failed=true;}return <section className="mx-auto max-w-3xl space-y-5"><h1 className="font-display text-4xl text-forest">Thông tin thu chi đã công bố</h1><p className="leading-7 text-ink-muted">Mỗi báo cáo được chủ trạm duyệt và có thời điểm chốt riêng. Tiền đã xác nhận, đã đối soát và số còn có thể dùng là các chỉ số khác nhau.</p>{failed?<p role="alert">Chưa tải được báo cáo. Vui lòng thử lại sau.</p>:!reports.length?<p className="rounded-2xl border border-line p-6">Chưa có báo cáo được công bố. Trạm chưa mở nhận tiền trực tuyến tại đây.</p>:reports.map((r,i)=><article key={i} className="space-y-3 rounded-2xl border border-line bg-surface p-5"><h2 className="font-display text-2xl text-forest">{r.title}</h2><p className="whitespace-pre-wrap text-sm leading-7">{r.purpose}</p><dl className="space-y-2 text-sm">{[["confirmed","Đã xác nhận sau hoàn"],["settled","Đã đối soát về quỹ"],["refunded","Đã hoàn"],["fees","Phí đã ghi nhận"],["spent","Đã chi"],["committed","Chi đã cam kết"],["approved_refunds","Hoàn đã duyệt, chờ thực hiện"],["available","Còn có thể dùng"]].map(([key,label])=><div key={key} className="flex justify-between gap-3"><dt>{label}</dt><dd>{formatVnd(Number(r[key]||0))}</dd></div>)}</dl><p className="text-xs text-ink-muted">Chốt lúc {new Date(String(r.as_of)).toLocaleString("vi-VN")}</p><p className="text-sm">Chính sách phần dư: {r.surplus_policy}</p>{r.proofs?.map((p,i)=><a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer" className="mr-3 inline-block text-sm text-forest underline">Chứng từ đã che thông tin {i+1}</a>)}<TransparencyHistory fundId={r.fund_id}/></article>)}</section>;}
