"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function CommunityAdminNav() {
  const path = usePathname();
  const links = [
    ["/admin/community", "Duyệt tin"],
    ["/admin/community/new", "Đăng tin nhận nuôi"],
    ["/admin/community/adoptions", "Hồ sơ nhận nuôi"],
    ["/admin/community/metrics", "Theo dõi"],
  ] as const;
  return (
    <nav aria-label="Quản lý cứu hộ" className="mb-5 flex flex-wrap gap-2 text-sm">
      {links.map(([href, label]) => {
        const active =
          href === "/admin/community"
            ? path === href || (path.startsWith("/admin/community/") && !links.some(([other]) => other !== href && path.startsWith(other)))
            : path === href || path.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`inline-flex min-h-10 items-center rounded-full px-4 py-2 font-semibold transition focus-visible:outline-2 focus-visible:outline-forest ${
              active ? "btn-primary border-transparent" : "btn-soft"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
