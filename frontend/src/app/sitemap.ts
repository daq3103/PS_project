import type { MetadataRoute } from "next";
import { api } from "@/lib/api-client";
import type { RescueAnimal } from "@/lib/rescue-types";
import { siteOrigin } from "@/lib/seo";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin();
  if (!origin) return [];

  const now = new Date();
  const entries: MetadataRoute.Sitemap = [
    { url: `${origin}/`, lastModified: now, changeFrequency: "daily", priority: 1.0 },
    { url: `${origin}/shop`, lastModified: now, changeFrequency: "daily", priority: 0.95 },
    { url: `${origin}/tram-cuu-ho`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${origin}/tram-cuu-ho/cac-be`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${origin}/tram-cuu-ho/minh-bach`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${origin}/tram-cuu-ho/dong-hanh`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${origin}/tram-cuu-ho/ung-ho`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
  ];

  const [categories, policies, animals, community] = await Promise.all([
    api.listCategories().catch(() => []),
    api.listPolicies().catch(() => []),
    api.rescueRequest<RescueAnimal[]>("rescue/animals?offset=0").catch(() => []),
    api.listCommunityPosts({ limit: 50 }).catch(() => ({ items: [], next_cursor: null })),
  ]);

  for (const c of categories) {
    entries.push({
      url: `${origin}/c/${c.slug}`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.85,
    });
  }

  for (let offset = 0; ; offset += 200) {
    const products = await api
      .listProducts(`limit=200&offset=${offset}&status=active`)
      .catch(() => []);
    for (const p of products) {
      if (p.status === "active") {
        entries.push({
          url: `${origin}/p/${p.slug}`,
          lastModified: now,
          changeFrequency: "daily",
          priority: 0.9,
        });
      }
    }
    if (products.length < 200) break;
  }

  for (const policy of policies) {
    entries.push({
      url: `${origin}/chinh-sach/${policy.slug}`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.4,
    });
  }

  for (const animal of animals) {
    if (animal?.slug) {
      entries.push({
        url: `${origin}/tram-cuu-ho/be/${animal.slug}`,
        lastModified: now,
        changeFrequency: "weekly",
        priority: 0.7,
      });
    }
  }

  for (const post of community.items) {
    if (post?.slug) {
      entries.push({
        url: `${origin}/tram-cuu-ho/${post.slug}`,
        lastModified: post.created_at ? new Date(post.created_at) : now,
        changeFrequency: "weekly",
        priority: 0.65,
      });
    }
  }

  return entries;
}
