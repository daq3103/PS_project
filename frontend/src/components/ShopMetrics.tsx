import type {TrafficReport} from "@/lib/analytics";

const fmt = (n:number)=>n.toLocaleString("vi-VN");
export function ShopMetrics({report}:{report:TrafficReport}){
  const data=report.shop;
  if(!data)return null;
  const cards=[
    ["Xem sản phẩm",data.views,"Lượt mở trang sản phẩm"],
    ["Thêm vào giỏ",data.adds,"Lần thêm thành công"],
    ["Bắt đầu thanh toán",data.starts,"Lượt có sản phẩm trong đơn"],
    ["Đơn đã đặt",data.orders,"Không tính đơn hủy và trả lại"],
  ] as const;
  return <section className="overflow-hidden rounded-2xl border border-line bg-surface" aria-label="Hành vi mua hàng">
    <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-5">
      <h2 className="text-lg font-semibold text-forest">Hành vi mua hàng</h2>
      <span className="text-xs text-ink-muted">Shop · {report.days===1?"Hôm nay":report.days+" ngày gần nhất"}</span>
    </div>
    <div className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-4">{cards.map(([title,n,hint],i)=>
      <div className={i===3?"rounded-xl bg-forest p-4 text-white":"rounded-xl bg-moss/5 p-4 text-forest"} key={title}>
        <p className="text-sm font-medium">{title}</p><p className="my-2 text-3xl font-semibold tabular-nums">{fmt(n)}</p>
        <span className="text-xs opacity-80">{hint}</span>
      </div>)}</div>
    <div className="flex flex-wrap gap-x-8 gap-y-2 px-5 text-sm text-ink">
      <span>Đã thanh toán <b>{fmt(data.paid)} đơn</b></span><span>Giá trị đơn đã thanh toán <b>{fmt(data.amount)} ₫</b></span><span>Đã hủy <b>{fmt(data.cancelled)}</b></span>
    </div>
    <p className="px-5 py-3 text-xs leading-relaxed text-ink-muted">Lượt thao tác có thể lặp lại. Khách mua ngay có thể bỏ qua giỏ hàng. Đơn tính theo ngày tạo và trạng thái hiện tại. Lượt thêm giỏ và bắt đầu thanh toán chỉ ghi từ khi cập nhật.</p>
    <div className="flex flex-wrap items-center gap-2 border-t border-line p-4 text-xs">
      <span className="mr-1 font-semibold text-forest">Đo lường quảng cáo</span>
      {([["Meta Pixel",data.pixel],["Conversions API",data.capi],["Google Analytics 4",data.ga4]] as const).map(([label,ready])=>
        <span key={label} className="rounded-full border border-line px-3 py-1.5">{label} · {ready?"Đã cấu hình":"Chưa kết nối"}</span>)}
    </div>
  </section>;
}
