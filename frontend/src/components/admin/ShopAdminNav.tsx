"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { adminGroups, shopSectionForPath } from "@/lib/admin-navigation";
import { useAdminUser } from "./AdminUserContext";

export function ShopAdminNav() {
  const pathname = usePathname();
  const user = useAdminUser();
  const activeSection = shopSectionForPath(pathname);
  if (!activeSection) return null;

  const allowed = new Set(
    adminGroups(user?.role, user?.staff_permissions)
      .flatMap(group => group.links)
      .map(link => link.href),
  );

  const visibleLinks = activeSection.links.filter(
    link => !link.hiddenInNav && allowed.has(link.href),
  );

  if (visibleLinks.length <= 1) return null;

  const activeHref = visibleLinks
    .filter(link => pathname === link.href || (link.href !== "/admin/shop" && pathname.startsWith(`${link.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <div className="mb-5 border-b border-line pb-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
          {activeSection.label}
        </span>
        <nav aria-label={activeSection.label} className="flex flex-wrap gap-2">
          {visibleLinks.map(link => {
            const active = link.href === activeHref;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-9 items-center rounded-full px-3.5 py-1.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-forest ${
                  active
                    ? "bg-forest text-white"
                    : "border border-line bg-surface text-ink-muted hover:border-forest/30 hover:bg-forest/8 hover:text-forest"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
