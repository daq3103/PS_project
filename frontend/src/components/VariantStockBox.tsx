"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { saleInfo } from "@/lib/product-pricing";
import { formatVnd } from "@/lib/format";
import { AddToCartButton, useProductPurchase } from "./AddToCartButton";
import { MobileStickyBuyBar } from "./MobileStickyBuyBar";

type StockRow = {
  variant_id: string;
  title: string;
  unit: string;
  low_stock_threshold?: number;
  cached_available_qty: number;
  nearest_expiry_date: string | null;
  price: number;
  compare_at_price?: number | null;
  is_active: boolean;
};

export function VariantStockBox({
  productId,
  productSlug,
  initial,
}: {
  productId: string;
  productSlug: string;
  initial: StockRow[];
}) {
  const [rows, setRows] = useState(initial);
  const [selected, setSelected] = useState(initial.find((r) => r.is_active)?.variant_id ?? "");

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const data = await api.getStock(productId);
        if (!alive) return;
        setRows(
          data.variants.map((v) => ({
            variant_id: v.variant_id,
            title: v.title,
            unit: v.unit,
            low_stock_threshold: v.low_stock_threshold,
            cached_available_qty: v.cached_available_qty,
            nearest_expiry_date: v.nearest_expiry_date,
            price: v.price,
            compare_at_price: v.compare_at_price,
            is_active: v.is_active,
          })),
        );
      } catch {
        /* keep initial */
      }
    };
    const id = setInterval(tick, 25000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [productId]);

  const activeRows = rows.filter((r) => r.is_active);
  const current = activeRows.find((r) => r.variant_id === selected) ?? activeRows[0];
  const sale = current ? saleInfo(current.price, current.compare_at_price) : null;
  const threshold = current?.low_stock_threshold ?? 5;
  const isLowStock = Boolean(
    current && current.cached_available_qty > 0 && current.cached_available_qty <= threshold,
  );

  const purchase = useProductPurchase({
    variantId: current?.variant_id ?? "",
    availableQty: current?.cached_available_qty ?? 0,
    unit: current?.unit || "cái",
    productSlug,
  });

  return (
    <>
      <div className="mt-5 space-y-4 rounded-xl border border-line bg-surface p-4 shadow-sm md:p-5">
        {current && (
          <div className="rounded-lg border border-line/70 bg-paper/70 p-3.5">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <p className={`font-display text-3xl font-semibold ${sale ? "text-danger" : "text-forest"}`}>
                {formatVnd(current.price)}
              </p>
              {sale && (
                <del className="text-sm text-ink-muted decoration-1">{formatVnd(sale.original)}</del>
              )}
              {sale && (
                <span className="rounded-full bg-danger px-2.5 py-0.5 text-xs font-bold text-white">
                  {sale.label}
                </span>
              )}
            </div>
            {sale && (
              <p className="mt-1.5 inline-flex items-center rounded-full bg-danger/10 px-2.5 py-0.5 text-xs font-semibold text-danger">
                Tiết kiệm {formatVnd(sale.savings)}
              </p>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
              {isLowStock ? (
                <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-danger">
                  Sắp hết – chỉ còn {current.cached_available_qty} {current.unit || "cái"}
                </span>
              ) : current.cached_available_qty > 0 ? (
                <span>
                  Còn {current.cached_available_qty} {current.unit || "cái"} · {current.title}
                </span>
              ) : (
                <span className="font-medium text-danger">Hết hàng</span>
              )}
              {current.nearest_expiry_date ? (
                <span>· HSD gần nhất {current.nearest_expiry_date}</span>
              ) : null}
            </div>
          </div>
        )}

        <div>
          <p className="text-sm font-medium text-ink">Chọn loại</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {activeRows.map((r) => (
              <button
                key={r.variant_id}
                type="button"
                onClick={() => setSelected(r.variant_id)}
                className={`rounded-full border px-4 py-2 text-sm transition duration-200 ${
                  current?.variant_id === r.variant_id
                    ? "border-forest bg-forest text-white"
                    : "border-line bg-paper text-ink hover:-translate-y-0.5 hover:border-forest/40 hover:bg-moss/5"
                }`}
                aria-pressed={current?.variant_id === r.variant_id}
              >
                {r.title.toLocaleLowerCase("vi-VN").includes(r.unit.toLocaleLowerCase("vi-VN"))
                  ? r.title
                  : `${r.title} · ${r.unit}`}
              </button>
            ))}
          </div>
        </div>

        {current &&
          (current.cached_available_qty > 0 ? (
            <AddToCartButton
              productSlug={productSlug}
              variantId={current.variant_id}
              availableQty={current.cached_available_qty}
              unit={current.unit}
              purchase={purchase}
            />
          ) : (
            <button
              type="button"
              disabled
              className="min-h-11 w-full cursor-not-allowed rounded-full bg-line/70 px-4 py-2.5 text-sm font-semibold text-ink-muted"
            >
              Hết hàng
            </button>
          ))}
      </div>

      <MobileStickyBuyBar
        variant={current}
        quantity={purchase.valid ? purchase.chosen : 1}
        loading={purchase.state === "loading"}
        onAddToCart={() => void purchase.submit(false)}
        onBuyNow={() => void purchase.submit(true)}
      />
    </>
  );
}
