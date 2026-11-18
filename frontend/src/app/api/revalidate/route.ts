import { timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
const allowed = new Set(["products", "categories", "community", "rescue", "station-config", "home-banners"]);

export async function POST(req: NextRequest) {
  const secret = process.env.REVALIDATE_SECRET;
  if (Number(req.headers.get("content-length") ?? 0) > 4096) {
    return NextResponse.json({ ok: false }, { status: 413 });
  }
  let body;
  try { body = await req.json(); } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (!secret || typeof body?.secret !== "string" ||
      Buffer.byteLength(body.secret) !== Buffer.byteLength(secret) ||
      !timingSafeEqual(Buffer.from(body.secret), Buffer.from(secret))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  if (!Array.isArray(body.tags) || body.tags.length > allowed.size ||
      body.tags.some((tag: unknown) => typeof tag !== "string" || !allowed.has(tag))) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  for (const tag of new Set<string>(body.tags)) {
    revalidateTag(tag);
    // Invalidate cached 404s too: they may have rendered before a record existed.
    if (tag === "products" || tag === "categories") {
      revalidatePath("/c/[category_slug]", "page");
    }
    if (tag === "home-banners") revalidatePath("/");
    if (tag === "community") revalidatePath("/tram-cuu-ho/[slug]", "page");
    if (tag === "rescue") revalidatePath("/tram-cuu-ho/be/[slug]", "page");
  }
  return NextResponse.json({ ok: true });
}
