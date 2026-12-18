import Link from "next/link";

const cards = [
  {
    href: "/tram-cuu-ho/bao-tin",
    title: "Báo tin sự kiện",
    description: "Gửi tin tiếp nhận: thú lạc, cần hỗ trợ, hoặc sự kiện cần trạm xử lý.",
  },
  {
    href: "/tram-cuu-ho/dang-tin",
    title: "Đăng tin nhận nuôi / tìm chủ",
    description: "Đăng tin cần tìm thú cưng, hoặc để trạm đăng tin tìm người chăm sóc.",
  },
  {
    href: "/tram-cuu-ho?post_type=adoption",
    title: "Hồ sơ nhận nuôi",
    description: "Xem các bé đang chờ người chăm sóc và gửi hồ sơ nhận nuôi.",
  },
] as const;

export function RescueHubCards({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Ba bước chính của Trạm cứu hộ" className={`grid gap-4 sm:grid-cols-3 ${className}`}>
      {cards.map(card => (
        <Link
          key={card.href}
          href={card.href}
          className="flex flex-col rounded-2xl border border-line bg-surface p-6 transition hover:border-forest/40 hover:bg-forest/5"
        >
          <h2 className="font-display text-xl text-forest">{card.title}</h2>
          <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-muted">{card.description}</p>
          <span className="btn-soft mt-4 w-fit px-4 py-2 text-sm">Bắt đầu →</span>
        </Link>
      ))}
    </nav>
  );
}
