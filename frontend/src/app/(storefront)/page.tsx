import Link from "next/link";
import HomePageContent from "@/components/HomePageContent";
import { ProductCard } from "@/components/ProductCard";
import { api, type ProductDto } from "@/lib/api-client";
import { pageMetadata, siteStructuredData } from "@/lib/seo";
import { BRAND } from "@/lib/brand";

export const revalidate = 60;
export function generateMetadata() {
  return pageMetadata(
    `${BRAND.name} — Phụ kiện thú cưng & Trạm cứu hộ`,
    BRAND.description,
    "/",
    { absoluteTitle: true },
  );
}

export default async function HomePage() {
  const [productResult, bannerResult] = await Promise.allSettled([
    api.listProducts("status=active&limit=6&sort=featured"),
    api.homeBanners(),
  ]);
  const products: ProductDto[] = productResult.status === "fulfilled" ? productResult.value : [];
  const banners = bannerResult.status === "fulfilled" ? bannerResult.value : undefined;
  const structuredData = siteStructuredData();
  return (
    <>
      {structuredData && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
          }}
        />
      )}
      <HomePageContent banners={banners}>
        {products.length > 0 && (
          <section aria-labelledby="home-products">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 id="home-products" className="font-display text-xl sm:text-3xl text-forest">
                Sản phẩm nổi bật
              </h2>
              <Link href="/shop" className="shrink-0 text-sm font-semibold text-forest hover:underline">
                Xem tất cả →
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
            <div className="mt-5 text-center">
              <Link href="/shop" className="inline-flex rounded-full bg-forest px-6 py-3 text-sm font-semibold text-white hover:bg-forest-deep">
                Khám phá Shop
              </Link>
            </div>
          </section>
        )}
      </HomePageContent>
    </>
  );
}
