"use client";

import { useEffect, useRef } from "react";
import { formatVnd } from "@/lib/format";
import { isDefaultVariantTitle } from "@/lib/product-display";
import { saleInfo } from "@/lib/product-pricing";

type StickyVariant = {
  variant_id: string;
  title: string;
  unit: string;
  price: number;
  compare_at_price?: number | null;
  cached_available_qty: number;
};

export function MobileStickyBuyBar({
  visible = true,
  variant,
  quantity,
  loading,
  onAddToCart,
  onBuyNow,
}: {
  visible?: boolean;
  variant: StickyVariant | undefined;
  quantity: number;
  loading: boolean;
  onAddToCart: () => void;
  onBuyNow: () => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (!visible) {
      root.style.removeProperty("--sticky-buy-offset");
      return;
    }
    const el = barRef.current;
    if (!el) {
      root.style.removeProperty("--sticky-buy-offset");
      return;
    }

    const updateOffset = () => {
      const isMobile = window.matchMedia("(max-width: 767.98px)").matches;
      const height = isMobile ? Math.ceil(el.getBoundingClientRect().height) : 0;
      if (height > 0) {
        root.style.setProperty("--sticky-buy-offset", `${height}px`);
      } else {
        root.style.removeProperty("--sticky-buy-offset");
      }
    };

    updateOffset();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateOffset) : null;
    observer?.observe(el);
    window.addEventListener("resize", updateOffset);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateOffset);
      root.style.removeProperty("--sticky-buy-offset");
    };
  }, [visible, variant?.variant_id]);

  if (!visible) return null;

  const sale = variant ? saleInfo(variant.price, variant.compare_at_price) : null;
  const inStock = Boolean(variant && variant.cached_available_qty > 0);

  return (
    <div
      ref={barRef}
      aria-label="Thanh mua nhanh"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 shadow-[0_-6px_24px_rgba(18,26,22,0.1)] backdrop-blur-md md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2">
        <div className="min-w-0 flex-1">
          {sale && (
            <del className="block truncate text-[11px] text-ink-muted decoration-1">
              {formatVnd(sale.original)}
            </del>
          )}
          <p className={`truncate font-display text-base font-semibold leading-tight ${sale ? "text-danger" : "text-ink"}`}>
            {variant ? formatVnd(variant.price) : "—"}
          </p>
          {variant && (
            <p className="truncate text-[11px] text-ink-muted">
              {isDefaultVariantTitle(variant.title)
                ? `Số lượng: ${quantity}`
                : `${variant.title}${quantity > 1 ? ` × ${quantity}` : ""}`}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {inStock ? (
            <>
              <button
                type="button"
                onClick={onAddToCart}
                disabled={loading}
                className="min-h-9 rounded-full border border-forest bg-paper px-3 py-1.5 text-xs font-semibold text-forest transition hover:bg-forest/10 disabled:opacity-60"
              >
                Thêm vào giỏ
              </button>
              <button
                type="button"
                onClick={onBuyNow}
                disabled={loading}
                className="min-h-9 rounded-full bg-forest px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-forest-deep disabled:opacity-60"
              >
                {loading ? "Đang xử lý…" : "Mua ngay"}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled
              className="min-h-9 cursor-not-allowed rounded-full bg-line/70 px-4 py-1.5 text-xs font-semibold text-ink-muted"
            >
              Hết hàng
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
