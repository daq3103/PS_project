import Link from "next/link";

export function PageStatus({ error = false, reset, admin = false }: { error?: boolean; reset?: () => void; admin?: boolean }) {
  return <section className="mx-auto my-8 max-w-2xl rounded-3xl border border-line bg-surface p-6 text-center md:p-12" aria-labelledby="page-status-title">
    <p className="text-sm font-semibold text-moss">{error ? "Hẹn bạn thử lại" : "404 · Không tìm thấy"}</p>
    <h1 id="page-status-title" className="mt-3 font-display text-3xl text-forest">{error ? "Trang này đang gặp trục trặc" : "Chúng tôi chưa tìm thấy trang bạn cần"}</h1>
    <p className="mt-4 text-ink-muted">{error ? "Bạn vui lòng thử lại sau ít phút hoặc khám phá các mục bên dưới." : "Liên kết có thể đã thay đổi hoặc nội dung không còn được hiển thị. Bạn vẫn có thể tiếp tục khám phá Pet Home."}</p>
    <nav aria-label="Tiếp tục khám phá" className="mt-6 flex flex-wrap justify-center gap-3">
      {reset && <button onClick={reset} className="rounded-full bg-forest px-5 py-3 text-sm font-semibold text-white">Thử lại</button>}
      {[["/", "Về trang chủ"], ["/shop", "Về cửa hàng"], ["/tram-cuu-ho", "Trạm cứu hộ"], ["/search", "Tìm kiếm"], ...(admin ? [["/admin", "Tổng quan quản trị"]] : [])].map(([href, label]) => <Link key={href} href={href} className="rounded-full border border-line px-5 py-3 text-sm font-medium text-forest hover:bg-forest/10">{label}</Link>)}
    </nav>
  </section>;
}
