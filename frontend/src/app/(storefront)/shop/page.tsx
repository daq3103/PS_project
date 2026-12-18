import { pageMetadata } from "@/lib/seo";
import { HOME_CATEGORIES } from "@/lib/catalog-navigation";
import { categoryBackgroundIsRemote, categoryBackgroundSrc } from "@/lib/category-background";
import Image from "next/image";
import Link from "next/link";
import { ProductCard } from "@/components/ProductCard";
import { api, type CategoryDto, type ProductDto } from "@/lib/api-client";

export function generateMetadata() { return pageMetadata("Shop thú cưng — Thức ăn và đồ dùng chó mèo", "Khám phá thức ăn, đồ dùng và phụ kiện dành cho chó mèo tại Pet Home. Xem giá, lựa chọn sản phẩm và tình trạng hàng.", "/shop"); }

export const revalidate = 60;

export default async function ShopPage() {
  let products: ProductDto[] = [];
  let categories: CategoryDto[] = [];
  try {
    [products, categories] = await Promise.all([
      api.listProducts("status=active&limit=24&sort=newest"),
      api.listCategories(true),
    ]);
  } catch {
    products = [];
    categories = [];
  }

  const cats =
    categories.length > 0
      ? categories
      : HOME_CATEGORIES.map((category, index) => ({ ...category, id: category.slug, sort_order: index, is_active: true }));

  return (
    <div>
      <h1 className="sr-only">Shop thú cưng</h1>

      <section className="mb-8">
        <h2 className="font-display text-xl text-ink sm:text-2xl">Danh mục</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {cats.map((c) => (
            <Link
              key={c.id}
              href={`/c/${c.slug}`}
              className="group relative block h-20 overflow-hidden rounded-lg sm:h-24"
            >
              <Image
                src={categoryBackgroundSrc(c)}
                alt=""
                fill
                unoptimized={categoryBackgroundIsRemote(categoryBackgroundSrc(c))}
                className="object-cover transition duration-500 group-hover:scale-105"
                sizes="(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 20vw"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-deep/80 via-forest-deep/25 to-transparent transition duration-300 group-hover:from-forest-deep/90" />
              <div className="absolute bottom-0 left-0 p-3">
                <span className="font-display text-base leading-tight text-white sm:text-lg">{c.name}</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-5 flex items-end justify-between gap-4">
          <h2 className="font-display text-2xl text-ink sm:text-3xl">Sản phẩm mới</h2>
          <Link
            href="/search"
            className="text-sm font-semibold text-forest underline-offset-4 transition duration-200 hover:text-forest-deep hover:underline"
          >
            Xem tất cả
          </Link>
        </div>
        {products.length === 0 ? (
          <div className="border-y border-line py-10">
            <p className="font-display text-xl text-ink">Chưa có sản phẩm để xem</p>
            <p className="mt-2 text-ink-muted">Quay lại sau hoặc xem danh mục khi shop cập nhật hàng.</p>
            <Link
              href="/search"
              className="mt-5 inline-block rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-forest-deep hover:shadow-md"
            >
              Xem danh mục
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-3">
            {products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
