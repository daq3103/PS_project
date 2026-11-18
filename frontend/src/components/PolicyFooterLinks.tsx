"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type PolicyLink } from "@/lib/api-client";

export function PolicyFooterLinks() {
  const pathname = usePathname();
  const [pages, setPages] = useState<PolicyLink[]>([]);

  useEffect(() => {
    let active = true;
    api.listPolicies(true).then(policies => {
      if (active) setPages(policies);
    }).catch(() => {
      if (active) setPages([]);
    });
    return () => { active = false; };
  }, [pathname]);

  if (!pages.length) return null;
  return (
    <nav aria-label="Chính sách">
      <h2 className="text-sm font-semibold text-forest">Chính sách</h2>
      <ul className="mt-4 space-y-3 text-sm text-ink-muted">
        {pages.map(page => (
          <li key={page.slug}>
            <Link href={`/chinh-sach/${page.slug}`} className="hover:text-forest hover:underline">
              {page.title}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
