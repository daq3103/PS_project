import { pageMetadata, productDescription, productImage, productStructuredData } from "@/lib/seo";
import { ProductMediaGallery } from "@/components/ProductMediaGallery";
import { ProductDescription } from "@/components/ProductDescription";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ProductCard } from "@/components/ProductCard";
import { ProductReviews } from "@/components/ProductReviews";
import { VariantStockBox } from "@/components/VariantStockBox";
import { api, ApiError, type ProductDto } from "@/lib/api-client";

const PET_LABEL: Record<string, string> = {
  dog: "Cho chó",
  cat: "Cho mèo",
  both: "Cho chó & mèo",
};

export async function generateMetadata({params}: {params: Promise<{product_slug: string}>}) {
  const {product_slug} = await params;
  try {
    const product = await api.getProductBySlug(product_slug);
    if (product.status !== "active") return {robots: {index: false}};
    return pageMetadata(product.seo_title || product.name, productDescription(product), `/p/${product.slug}`);
  } catch { return {title: "Không tìm thấy sản phẩm", robots: {index: false}}; }
}

export default async function ProductPage({ params }: { params: Promise<{ product_slug: string }> }) {
  const { product_slug } = await params;
  let product;
  try {
    product = await api.getProductBySlug(product_slug);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  }
  if (product.status !== "active") notFound();

  const initialStock = product.variants.map((v) => ({
    variant_id: v.id,
    title: v.title,
    unit: v.options?.unit || (product.is_combo ? "combo" : "cái"),
    low_stock_threshold: v.low_stock_threshold,
    cached_available_qty: v.cached_available_qty,
    nearest_expiry_date: v.nearest_expiry_date,
    price: v.price,
    compare_at_price: v.compare_at_price,
    is_active: v.is_active,
  }));

  const structuredData = productStructuredData(product);
  const photos = product.images?.length
    ? [...product.images]
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((image) => ({ src: image.r2_url, alt: image.alt_text || product.name }))
    : [{ src: productImage(product), alt: product.name }];

  if (product.is_combo) {
    return (
      <article className="grid items-start gap-8 pb-24 md:grid-cols-2 md:pb-0">
        {structuredData && (
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
            }}
          />
        )}
        <div className="min-w-0">
          <ProductMediaGallery title={product.name} photos={photos} />
        </div>
        <div className="min-w-0">
          <h1 className="font-display text-3xl leading-tight text-ink md:text-4xl">
            {product.name}
          </h1>
          <VariantStockBox
            productId={product.id}
            productSlug={product.slug}
            initial={initialStock}
            isCombo
            comboComponents={product.combo_components ?? []}
          />
          {(product.description || product.video_url) && (
            <div className="mt-6 border-t border-line pt-5">
              <ProductDescription
                description={product.description}
                videoUrl={product.video_url}
                title={product.name}
              />
            </div>
          )}
        </div>
      </article>
    );
  }

  const policies = api.listPolicies().catch(() => []);
  const reviewsPromise = api.getProductReviews(product.slug).catch(() => ({
    average: 0,
    count: 0,
    items: [],
  }));
  let related: ProductDto[] = [];
  try {
    related = await api.listProducts(
      `status=active&category_id=${product.category_id}&limit=4&sort=newest`,
    );
  } catch {
    related = [];
  }
  const [loadedPolicies, reviews] = await Promise.all([policies, reviewsPromise]);
  const productPolicies = loadedPolicies
    .filter(policy => (policy.slug === "doi-tra" || policy.slug === "giao-hang") && policy.product_summary)
    .sort((a, b) => Number(b.slug === "doi-tra") - Number(a.slug === "doi-tra"));
  const relatedProducts = related.filter((p) => p.id !== product.id).slice(0, 4);

  const activeVariants = product.variants.filter((v) => v.is_active);
  const weights = activeVariants.map((v) => v.weight_grams ?? 0).filter((w) => w > 0);
  const minWeight = weights.length ? Math.min(...weights) : 0;
  const maxWeight = weights.length ? Math.max(...weights) : 0;

  const dimensions = activeVariants.map(v => [v.length_cm, v.width_cm, v.height_cm].filter(Boolean).join("×")).filter(Boolean).join(", ");
  return (
    <article className="grid items-start gap-8 pb-24 md:grid-cols-2 md:pb-0">
      {structuredData && <script type="application/ld+json" dangerouslySetInnerHTML={{__html: JSON.stringify(structuredData).replace(/</g, "\\u003c")}} />}
      <div className="min-w-0 space-y-5">
        <ProductMediaGallery title={product.name} photos={photos} />
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <InfoCard title="Giao hàng">
            <ul className="list-disc space-y-1 pl-4 text-sm text-ink-muted">
              <li>Giao COD hoặc chuyển khoản VietQR</li>
              <li>Miễn phí vận chuyển tuỳ khu vực</li>
              <li>Đóng gói cẩn thận trước khi giao</li>
            </ul>
          </InfoCard>
          <InfoCard title="Đổi / trả">
            <ul className="list-disc space-y-1 pl-4 text-sm text-ink-muted">
              <li>Kiểm tra hàng trước khi thanh toán</li>
              <li>Giữ nguyên bao bì để đổi trả</li>
            </ul>
          </InfoCard>
        </div>

      </div>
      <div className="min-w-0 md:row-span-2">
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
          {product.brand ? <span>{product.brand}</span> : null}
          {product.brand && product.pet_type ? (
            <span className="text-line">|</span>
          ) : null}
          {product.pet_type ? <span>{PET_LABEL[product.pet_type] ?? product.pet_type}</span> : null}
        </div>
        <h1 className="mt-2 font-display text-3xl leading-tight text-ink md:text-4xl">
          {product.name}
        </h1>
        {product.short_description && (
          <p className="mt-3 text-ink-muted">{product.short_description}</p>
        )}

        <VariantStockBox
          productId={product.id}
          productSlug={product.slug}
          initial={initialStock}
          requiresPrintText={Boolean(product.requires_print_text)}
          printTextMaxLength={product.print_text_max_length ?? 30}
        />
        {productPolicies.length > 0 && (
          <p className="mt-3 flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
            {productPolicies.map((policy, index) => (
              <span key={policy.slug} className="inline-flex items-center gap-x-2">
                {index > 0 && <span aria-hidden="true">·</span>}
                <Link href={`/chinh-sach/${policy.slug}`} className="text-forest underline">
                  {policy.product_summary}
                </Link>
              </span>
            ))}
          </p>
        )}

        <div className="mt-8 space-y-4 border-t border-line pt-6 text-sm">
          <InfoRow label="Mã sản phẩm" value={product.slug} />
          {minWeight > 0 && (
            <InfoRow
              label="Khối lượng"
              value={minWeight === maxWeight ? `${minWeight} g` : `${minWeight}-${maxWeight} g`}
            />
          )}
          {dimensions && <InfoRow label="Kích cỡ" value={dimensions} />}
          {product.life_stage ? <InfoRow label="Giai đoạn" value={product.life_stage} /> : null}
        </div>

      </div>

      <div className="min-w-0">
        {(product.description || product.video_url) && (
          <div className="mt-8 border-t border-line pt-6">
            <h2 className="font-display text-xl text-ink">Mô tả</h2>
            <div className="mt-3">
              <ProductDescription description={product.description} videoUrl={product.video_url} title={product.name} />
            </div>
          </div>
        )}

      </div>

      <ProductReviews reviews={reviews} />

      {relatedProducts.length > 0 && (
        <section className="mt-10 md:col-span-2">
          <h2 className="font-display text-2xl text-ink">Sản phẩm liên quan</h2>
          <div className="mt-5 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {relatedProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </article>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      <span className="text-ink-muted">{label}:</span>
      <span className="font-medium text-ink">{value}</span>
    </div>
  );
}

function InfoCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-sm border border-line bg-surface p-4">
      <h3 className="font-medium text-ink">{title}</h3>
      <div className="mt-2">{children}</div>
    </div>
  );
}
