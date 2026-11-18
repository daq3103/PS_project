"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { saleInfo } from "@/lib/product-pricing";
import { formatVnd } from "@/lib/format";
import { AddToCartButton } from "./AddToCartButton";

type StockRow = {
  variant_id: string;
  title: string;
  unit: string;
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

  const current = rows.find((r) => r.variant_id === selected && r.is_active) ?? rows.find(r => r.is_active);

  const sale = current ? saleInfo(current.price, current.compare_at_price) : null;

  return (
    <div className="mt-6 space-y-4 rounded-sm border border-line bg-surface p-4 md:p-5">
      <p className="text-sm font-medium text-ink">Chọn loại</p>
      <div className="flex flex-wrap gap-2">
        {rows
          .filter((r) => r.is_active)
          .map((r) => (
            <button
              key={r.variant_id}
              type="button"
              onClick={() => setSelected(r.variant_id)}
              className={`rounded-full border px-4 py-2 text-sm transition duration-200 ${
                selected === r.variant_id
                  ? "border-forest bg-forest text-white"
                  : "border-line bg-paper text-ink hover:-translate-y-0.5 hover:border-forest/40 hover:bg-moss/5"
              }`}
              aria-pressed={selected === r.variant_id}
            >
              {r.title.toLocaleLowerCase("vi-VN").includes(r.unit.toLocaleLowerCase("vi-VN")) ? r.title : `${r.title} · ${r.unit}`}
            </button>
          ))}
      </div>
      {current && (
        <div className="space-y-4">
          <div>
            <div className="flex flex-wrap items-baseline gap-3">
              {sale && <del className="text-sm text-ink-muted decoration-1">{formatVnd(sale.original)}</del>}
              <p className={`font-display text-2xl ${sale ? "text-danger" : "text-ink"}`}>{formatVnd(current.price)}</p>
              {sale && <span className="rounded-lg bg-danger px-2 py-1 text-xs font-bold text-white">{sale.label}</span>}
            </div>
            <p className="mt-1 text-sm text-ink-muted">
              Còn {current.cached_available_qty} {current.unit || "cái"} · {current.title}
            </p>
            {current.nearest_expiry_date ? (
              <p className="mt-0.5 text-sm text-ink-muted">
                HSD gần nhất {current.nearest_expiry_date}
              </p>
            ) : null}
          </div>
          {current.cached_available_qty > 0 ? (
            <AddToCartButton productSlug={productSlug} variantId={current.variant_id} availableQty={current.cached_available_qty} unit={current.unit} />
          ) : (
            <span className="text-sm text-danger">Hết hàng</span>
          )}
        </div>
      )}

    </div>
  );
}
