import { productImage } from "@/lib/seo";
import Image from "next/image";
import Link from "next/link";
import type { ProductDto } from "@/lib/api-client";
import { lowestPriceVariant, saleInfo } from "@/lib/product-pricing";
import { formatVnd } from "@/lib/format";

export function ProductCard({ product }: { product: ProductDto }) {
  const active = product.variants.filter((v) => v.is_active);
  const priced = lowestPriceVariant(active);
  const minPrice = priced?.price ?? null;
  const sale = priced ? saleInfo(priced.price, priced.compare_at_price) : null;
  const stock = active.reduce((s, v) => s + v.cached_available_qty, 0);

  return (
    <Link
      href={`/p/${product.slug}`}
      className="group relative block min-w-0 rounded-sm border border-transparent bg-surface p-2 sm:p-3 transition duration-200 hover:border-line hover:shadow-sm"
    >
      <div className="relative mb-3 aspect-[4/3] overflow-hidden bg-forest/8">
        <Image
          src={productImage(product)}
          unoptimized
          alt={product.name}
          fill
          className="object-cover transition duration-500 group-hover:scale-105"
          sizes="(max-width: 1023px) 50vw, 33vw"
        />
      </div>
      {sale && (
        <span className="absolute -right-1.5 -top-1.5 z-10 rounded-xl bg-danger px-3 py-1.5 text-sm font-bold leading-none text-white shadow-md ring-2 ring-surface">
          {sale.label}
        </span>
      )}
      <h3 className="break-words font-display text-base sm:text-xl leading-snug text-ink transition group-hover:text-forest">
        {product.name}
      </h3>
      {product.brand && (
        <p className="mt-1 text-sm text-ink-muted transition group-hover:text-ink">
          {product.brand}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-3">
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          {sale && <del className="text-xs text-ink-muted decoration-1">{formatVnd(sale.original)}</del>}
          <span className={`font-semibold ${sale ? "text-danger" : "text-ink group-hover:text-forest"}`}>{minPrice != null ? formatVnd(minPrice) : "—"}</span>
        </span>
        {stock <= 0 && <span className="text-sm font-medium text-danger">Hết hàng</span>}
      </div>
    </Link>
  );
}
