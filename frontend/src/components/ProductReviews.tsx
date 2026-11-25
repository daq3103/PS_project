import type { ProductReviewsDto } from "@/lib/api-client";

const SAMPLE_REVIEWS = [
  {
    id: "sample-1",
    reviewer: "Khách hàng mẫu",
    content: "Nhận xét thực tế của khách về chất lượng sản phẩm và mức độ phù hợp với thú cưng sẽ hiển thị tại đây.",
  },
  {
    id: "sample-2",
    reviewer: "Khách hàng mẫu",
    content: "Chia sẻ về quy cách đóng gói, hạn sử dụng và tốc độ giao hàng từ đơn hàng đã hoàn tất.",
  },
  {
    id: "sample-3",
    reviewer: "Khách hàng mẫu",
    content: "Mọi đánh giá từ người mua đều được kiểm duyệt trước khi hiển thị công khai trên trang sản phẩm.",
  },
];

function StarRow({ rating, label }: { rating: number; label: string }) {
  const filled = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span role="img" aria-label={label} className="inline-flex items-center gap-0.5 text-honey">
      {[1, 2, 3, 4, 5].map((star) => (
        <svg
          key={star}
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill={star <= filled ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.5"
          className="h-4 w-4"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="m10 2.5 2.32 4.7 5.18.75-3.75 3.66.89 5.16L10 14.33l-4.64 2.44.89-5.16L2.5 7.95l5.18-.75L10 2.5Z"
          />
        </svg>
      ))}
    </span>
  );
}

export function ProductReviews({ reviews }: { reviews: ProductReviewsDto }) {
  const hasRealReviews = reviews.count > 0;

  return (
    <section aria-labelledby="product-reviews-heading" className="mt-10 border-t border-line pt-8 md:col-span-2">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="product-reviews-heading" className="font-display text-2xl text-ink">
          Đánh giá
        </h2>
        {hasRealReviews && (
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <StarRow rating={reviews.average} label={`Trung bình ${reviews.average.toFixed(1)} trên 5 sao`} />
            <span className="font-semibold text-ink">{reviews.average.toFixed(1)} / 5</span>
            <span className="text-ink-muted">({reviews.count} đánh giá)</span>
          </div>
        )}
      </div>

      {hasRealReviews ? (
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {reviews.items.map((item) => (
            <article key={item.id} className="rounded-xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-ink">{item.reviewer_name}</span>
                  <StarRow rating={item.rating} label={`${item.rating} trên 5 sao`} />
                </div>
                <time dateTime={item.created_at} className="text-xs text-ink-muted">
                  {new Date(item.created_at).toLocaleDateString("vi-VN")}
                </time>
              </div>
              {item.content && (
                <p className="mt-2.5 text-sm leading-relaxed text-ink">{item.content}</p>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="mt-3">
          <p className="text-sm text-ink-muted">
            Chưa có đánh giá thật cho sản phẩm này. Các đánh giá dưới đây chỉ là minh hoạ giao diện.
          </p>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {SAMPLE_REVIEWS.map((sample) => (
              <div
                key={sample.id}
                className="rounded-xl border border-dashed border-line bg-paper/80 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-ink-muted">{sample.reviewer}</span>
                  <span className="rounded-full border border-honey/40 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-honey">
                    Minh hoạ
                  </span>
                </div>
                <p className="mt-2.5 text-sm leading-relaxed text-ink-muted">{sample.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
