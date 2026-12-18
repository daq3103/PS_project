import Link from "next/link";
import { api } from "@/lib/api-client";
import { RESCUE_CONFIG } from "@/config/rescue";
import type { RescueAnimal } from "@/lib/rescue-types";
import { pageMetadata } from "@/lib/seo";

export const revalidate = 60;
export function generateMetadata() {
  return pageMetadata(
    "Các bé đang chờ nhận nuôi",
    "Danh sách hồ sơ các bé chó mèo đang được chăm sóc và tìm mái ấm mới tại Trạm cứu hộ Pet Home.",
    "/tram-cuu-ho/cac-be",
  );
}
export default async function AnimalsPage({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}) {
  const params=await searchParams;
  const offset=Math.max(0,Number(params.offset)||0);
  const query=new URLSearchParams({offset:String(offset)});
  for(const key of ["species","q","size","min_age","max_age","available"])if(params[key])query.set(key,params[key]!);
  const pageLink=(next:number)=>{const value=new URLSearchParams(query);value.set("offset",String(next));return `?${value}`;};
  let animals:RescueAnimal[]=[];let failed=false;
  try {animals=await api.rescueRequest<RescueAnimal[]>(`rescue/animals?${query}`);} catch {failed=true;}
  return <div className="space-y-6"><header className="rounded-3xl border border-line bg-surface p-6 md:p-10"><p className="text-sm text-moss">Trạm cứu hộ · {RESCUE_CONFIG.area}</p><h1 className="mt-2 font-display text-4xl text-forest">Theo dõi các bé tại trạm</h1><p className="mt-3 max-w-2xl leading-7 text-ink-muted">Mỗi bé có một hồ sơ riêng để lưu hành trình được chăm sóc và tìm mái ấm. Chúng mình chỉ công bố những nội dung đã được duyệt.</p></header><nav aria-label="Lọc theo loài" className="flex gap-4 text-sm text-forest"><Link href="/tram-cuu-ho/cac-be">Tất cả</Link><Link href="?species=dog">Chó</Link><Link href="?species=cat">Mèo</Link></nav>
    <form className="grid gap-3 rounded-2xl border border-line p-5 sm:grid-cols-2 lg:grid-cols-3"><label className="text-sm">Tên, màu lông, giống hoặc khu vực<input name="q" defaultValue={params.q} maxLength={100} className="mt-1 block w-full rounded-xl border border-line p-2"/></label><label className="text-sm">Loài<select name="species" defaultValue={params.species||""} className="mt-1 block w-full rounded-xl border border-line p-2"><option value="">Tất cả</option><option value="dog">Chó</option><option value="cat">Mèo</option></select></label><label className="text-sm">Kích thước<select name="size" defaultValue={params.size||""} className="mt-1 block w-full rounded-xl border border-line p-2"><option value="">Tất cả / chưa rõ</option><option value="small">Nhỏ</option><option value="medium">Vừa</option><option value="large">Lớn</option></select></label><label className="text-sm">Tuổi từ (tháng)<input name="min_age" type="number" min={0} max={480} defaultValue={params.min_age} className="mt-1 block w-full rounded-xl border border-line p-2"/></label><label className="text-sm">Tuổi đến (tháng)<input name="max_age" type="number" min={0} max={480} defaultValue={params.max_age} className="mt-1 block w-full rounded-xl border border-line p-2"/></label><div className="space-y-3 text-sm"><label className="flex gap-2"><input name="available" type="checkbox" value="true" defaultChecked={params.available==="true"}/>Đang nhận hồ sơ nhận nuôi</label><button className="rounded-full bg-forest px-5 py-2 text-white">Tìm bé phù hợp</button></div></form>
    {failed?<p role="alert">Chưa tải được hồ sơ. Vui lòng thử lại sau.</p>:!animals.length?<div className="rounded-2xl border border-line p-8 text-center"><p>Các hồ sơ đang được cập nhật.</p><p className="mt-2 text-sm text-ink-muted">Bạn vẫn có thể xem tin cộng đồng hoặc liên hệ với trạm.</p><Link href="/tram-cuu-ho" className="mt-4 inline-block text-forest underline">Xem tin cộng đồng</Link></div>:<div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{animals.map(a=><Link href={`/tram-cuu-ho/be/${a.slug}`} key={a.id} className="overflow-hidden rounded-2xl border border-line bg-surface hover:shadow-md">{a.images?.[0]?<img src={a.images[0].url} alt={a.name} className="aspect-[4/3] w-full object-cover"/>:<div className="flex aspect-[4/3] items-center justify-center bg-moss/10 text-5xl" aria-hidden="true">🐾</div>}<div className="space-y-2 p-5"><p className="text-xs text-moss">{a.code} · {a.public_area}</p><h2 className="font-display text-2xl text-forest">{a.name}</h2><p className="text-sm text-ink-muted">{a.species==="dog"?"Chó":"Mèo"} · {a.age_months===null?"Chưa rõ tuổi":`Khoảng ${a.age_months} tháng`}</p><p className="text-sm text-forest">{a.adoption_state==="open"?"Đang nhận hồ sơ":a.adoption_state==="handed_over"?"Đã bàn giao":a.adoption_state==="matching"?"Đang ghép gia đình":"Đang được chăm sóc"}</p></div></Link>)}</div>}
    <div className="flex justify-between text-sm text-forest">{offset>0?<Link href={pageLink(Math.max(0,offset-24))}>Trang trước</Link>:<span/>}{animals.length===24&&<Link href={pageLink(offset+24)}>Trang sau</Link>}</div></div>;
}
