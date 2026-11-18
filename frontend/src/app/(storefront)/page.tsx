import Link from "next/link";
import HomePageContent from "@/components/HomePageContent";
import { ProductCard } from "@/components/ProductCard";
import { api, type ProductDto } from "@/lib/api-client";
import { pageMetadata } from "@/lib/seo";
import { BRAND } from "@/lib/brand";

export const revalidate = 60;
export function generateMetadata() { return pageMetadata("PetHome — Chăm sóc và kết nối thú cưng", BRAND.description, "/"); }

export default async function HomePage() {
  const [productResult, bannerResult] = await Promise.allSettled([
    api.listProducts("status=active&limit=6&sort=newest"), api.homeBanners(),
  ]);
  const products: ProductDto[] = productResult.status === "fulfilled" ? productResult.value : [];
  const banners = bannerResult.status === "fulfilled" ? bannerResult.value : undefined;
  return <>
    <HomePageContent banners={banners} />
    {products.length > 0 && <section className="mt-12" aria-labelledby="home-products">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h2 id="home-products" className="font-display text-3xl text-forest">Mới về tại Shop</h2>
        <Link href="/shop" className="text-sm font-semibold text-forest underline">Khám phá Shop</Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {products.map(product => <ProductCard key={product.id} product={product} />)}
      </div>
    </section>}
  </>;
}
