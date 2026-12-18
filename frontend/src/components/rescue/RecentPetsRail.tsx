import Image from "next/image";
import Link from "next/link";
import type { CommunityPostPublicOut } from "@/lib/api-client";
import { postTypeLabels } from "@/components/community/labels";

const PET_LABELS: Record<string, string> = {
  dog: "Chó",
  cat: "Mèo",
  other: "Khác",
};

export function RecentPetsRail({ posts }: { posts: CommunityPostPublicOut[] }) {
  if (!posts.length) return null;

  return (
    <section aria-label="Tin đăng gần nhất" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl text-forest">Tin mới nhất</h2>
          <p className="mt-1 text-sm text-ink-muted">Các bé vừa được cộng đồng và trạm đăng — kéo ngang để xem thêm.</p>
        </div>
        <Link href="/tram-cuu-ho?post_type=lost_pet" className="text-sm font-semibold text-forest underline-offset-4 hover:underline">
          Xem tất cả
        </Link>
      </div>
      <div className="-mx-4 overflow-x-auto px-4 pb-2 md:-mx-0 md:px-0">
        <ul className="flex w-max snap-x snap-mandatory gap-4">
          {posts.map(post => {
            const thumb = post.images[0];
            return (
              <li key={post.id} className="w-52 shrink-0 snap-start sm:w-56">
                <Link
                  href={`/tram-cuu-ho/${post.slug}`}
                  className="group flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-surface transition hover:border-forest/40 hover:shadow-sm"
                >
                  <div className="relative h-56 w-full shrink-0 overflow-hidden bg-forest/10 sm:h-60">
                    {thumb ? (
                      <Image
                        unoptimized
                        src={thumb.url}
                        alt={post.title}
                        fill
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                        sizes="224px"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-xs text-ink-muted">Chưa có ảnh</div>
                    )}
                    <span className="absolute left-2 top-2 rounded-full bg-forest/90 px-2 py-0.5 text-[11px] font-semibold text-white">
                      {postTypeLabels[post.post_type] ?? "Tin cứu hộ"}
                    </span>
                  </div>
                  <div className="flex min-h-[5.75rem] flex-1 flex-col gap-1 p-3">
                    <p className="text-[11px] text-ink-muted">
                      {PET_LABELS[post.pet_type] ?? "Pet"}
                      {post.province_name ? ` · ${post.province_name}` : ""}
                    </p>
                    <h3 className="line-clamp-2 min-h-[2.5rem] font-display text-base leading-snug text-ink group-hover:text-forest">
                      {post.title}
                    </h3>
                    <p className="mt-auto text-[11px] text-ink-muted">
                      {new Date(post.created_at).toLocaleDateString("vi-VN")}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
