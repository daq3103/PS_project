import type { MetadataRoute } from "next";
import { indexingEnabled, siteOrigin } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const origin = siteOrigin();
  return {
    rules: indexingEnabled()
      ? {
          userAgent: "*",
          allow: "/",
          disallow: ["/admin/", "/account/", "/api/", "/cart", "/checkout", "/catalog-filter/"],
        }
      : {
          userAgent: "*",
          disallow: "/",
        },
    ...(origin ? { sitemap: `${origin}/sitemap.xml` } : {}),
  };
}
