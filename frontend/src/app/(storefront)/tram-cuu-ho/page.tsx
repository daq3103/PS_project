import Link from "next/link";
import { redirect } from "next/navigation";
import { api } from "@/lib/api-client";
import { PostCard } from "@/components/community/PostCard";
import { FeedFilters } from "@/components/community/FeedFilters";
import { RecentPetsRail } from "@/components/rescue/RecentPetsRail";
import { RescueHubCards } from "@/components/rescue/RescueHubCards";
import { pageMetadata } from "@/lib/seo";

export const revalidate = 30;
export function generateMetadata() {
  return pageMetadata(
    "Trạm cứu hộ & Nhận nuôi thú cưng",
    "Tìm thú cưng thất lạc, báo tin cứu hộ và đăng ký nhận nuôi các bé chó mèo tại Trạm cứu hộ Pet Home.",
    "/tram-cuu-ho",
  );
}
const titles: Record<string, string> = {
  lost_pet: "Cần tìm thú cưng",
  adoption: "Cần tìm người chăm sóc",
};

const FEED_TYPES = new Set(["lost_pet", "adoption"]);

function hasSearchQuery(params: Record<string, string | undefined>) {
  return Boolean(params.q?.trim());
}

function hasAdvancedFilters(params: Record<string, string | undefined>) {
  return ["breed", "colors", "coat_length", "pattern", "sex", "size", "date_from", "date_to", "cursor", "province_id", "pet_type"].some(
    key => !!params[key],
  ) || (params.lifecycle_status != null && params.lifecycle_status !== "open");
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  if (params.post_type === "found_pet") {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value && key !== "post_type") query.set(key, value);
    query.set("post_type", "lost_pet");
    redirect(`/tram-cuu-ho?${query}`);
  }
  const tab = params.post_type ?? "";
  const showHub = !tab && !hasSearchQuery(params) && !hasAdvancedFilters(params);
  const showFeed =
    FEED_TYPES.has(tab) || hasSearchQuery(params) || hasAdvancedFilters(params) || params.advanced === "1";
  const filterVariant = hasAdvancedFilters(params) || params.advanced === "1" ? "full" : "simple";

  const link = (changes: Record<string, string | null>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
    for (const [key, value] of Object.entries(changes)) {
      if (value) query.set(key, value);
      else query.delete(key);
    }
    return `/tram-cuu-ho?${query}`;
  };

  try {
    const config = await api.communityConfig();
    if (!config.enabled) return <p className="p-8">Trạm cứu hộ đang tạm ngưng. Vui lòng quay lại sau.</p>;

    if (showHub) {
      const recent = await api
        .listCommunityPosts({ lifecycle_status: "open", limit: 12 })
        .catch(() => null);
      return (
        <div className="space-y-8">
          <section className="rounded-2xl border border-forest/15 bg-forest/5 px-5 py-8 md:px-8 md:py-10">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-moss">Cộng đồng yêu thú cưng · Trạm cứu hộ</p>
            <h1 className="font-display text-3xl text-forest md:text-4xl">Cùng đưa các bé về nhà</h1>
            <p className="mt-3 max-w-xl leading-relaxed text-ink-muted">
              Ba bước rõ ràng: báo tin sự kiện, đăng tin tìm chủ / nhận nuôi, và gửi hồ sơ nhận nuôi.
            </p>
          </section>
          <RescueHubCards />
          <RecentPetsRail posts={recent?.items ?? []} />
        </div>
      );
    }

    const [catalog, options, feed] = await Promise.all([
      api.communityLocations().catch(() => null),
      api.communityPetOptions().catch(() => null),
      showFeed
        ? api
            .listCommunityPosts({
              post_type: (FEED_TYPES.has(tab) ? tab : undefined) as "lost_pet" | "adoption" | undefined,
              province_id: params.province_id ? Number(params.province_id) : undefined,
              pet_type: (params.pet_type || undefined) as "dog" | "cat" | "other" | undefined,
              lifecycle_status: params.lifecycle_status || "open",
              cursor: params.cursor,
              limit: 12,
              q: params.q,
              breed: params.breed,
              colors: params.colors,
              coat_length: params.coat_length,
              pattern: params.pattern,
              sex: params.sex,
              size: params.size,
              date_from: params.date_from,
              date_to: params.date_to,
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    if (!catalog || !options) throw new Error("Không tải được bộ lọc cứu hộ");

    const heading = titles[tab] ?? (hasSearchQuery(params) ? "Kết quả tìm kiếm" : "Tin cứu hộ");

    return (
      <div className="space-y-6">
        <section className="rounded-2xl border border-forest/15 bg-forest/5 px-5 py-6 md:px-8">
          <Link href="/tram-cuu-ho" className="text-sm text-forest underline">
            ← Trang chủ Trạm cứu hộ
          </Link>
          <h1 className="mt-2 font-display text-3xl text-forest md:text-4xl">{heading}</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-muted">
            {tab === "lost_pet"
              ? "Lướt tin thú cưng cần tìm do cộng đồng đăng. Bạn cũng có thể đăng tin mới để nhờ mọi người hỗ trợ."
              : tab === "adoption"
                ? "Tin cần người chăm sóc do quản trị viên trạm đăng và duyệt."
                : "Dùng bộ lọc hoặc từ khóa để thu hẹp danh sách."}
          </p>
          {tab === "lost_pet" && (
            <Link href="/tram-cuu-ho/dang-tin" className="mt-4 inline-block rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-white">
              Đăng tin cần tìm thú cưng
            </Link>
          )}
        </section>
        <FeedFilters
          key={new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => !!entry[1])).toString()}
          params={params}
          options={options}
          provinces={catalog.provinces}
          variant={filterVariant}
        />
        {!feed ? (
          <p role="alert" className="rounded-xl border border-line p-5 text-sm">
            Chưa tải được tin. Hãy kiểm tra lại bộ lọc, bảo đảm ngày bắt đầu không sau ngày kết thúc, rồi thử lại.
          </p>
        ) : feed.items.length ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {feed.items.map(post => (
              <PostCard key={post.id} post={post} options={options} />
            ))}
          </div>
        ) : (
          <div className="space-y-3 rounded-sm border border-line p-10 text-center">
            <p>Chưa có tin phù hợp.</p>
            <p className="text-sm text-ink-muted">Thử bỏ bớt bộ lọc hoặc mở rộng khu vực.</p>
            <Link href={tab ? `/tram-cuu-ho?post_type=${encodeURIComponent(tab)}` : "/tram-cuu-ho"} className="inline-block text-forest underline">
              Xem lại danh sách
            </Link>
            <br />
            {tab === "lost_pet" && (
              <Link href="/tram-cuu-ho/dang-tin" className="inline-block text-sm text-forest underline">
                Đăng tin cần tìm thú cưng
              </Link>
            )}
          </div>
        )}
        <div className="flex justify-between">
          {params.cursor ? (
            <Link href={link({ cursor: null })} className="text-forest underline">
              Về đầu danh sách
            </Link>
          ) : (
            <span />
          )}
          {feed?.next_cursor && (
            <Link href={link({ cursor: feed.next_cursor })} className="rounded-full border border-line px-5 py-2">
              Trang tiếp theo
            </Link>
          )}
        </div>
      </div>
    );
  } catch {
    return (
      <div className="space-y-3 p-8">
        <p role="alert">Không tải được tin hoặc bộ lọc không hợp lệ.</p>
        <Link href="/tram-cuu-ho" className="text-forest underline">
          Tải lại danh sách
        </Link>
      </div>
    );
  }
}