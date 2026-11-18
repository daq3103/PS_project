"use client";

import { useEffect, useState } from "react";
import { notify } from "@/lib/notifications";
import { api } from "@/lib/api-client";

export function AddToCartButton({ variantId, availableQty, unit, productSlug }: { variantId: string; availableQty: number; unit: string; productSlug?: string }) {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");
  const [quantity, setQuantity] = useState("1");
  const maxQty = Math.min(99, Math.max(0, availableQty));
  const chosen = Number(quantity);
  const valid = /^\d+$/.test(quantity) && Number.isInteger(chosen) && chosen >= 1 && chosen <= maxQty;

  useEffect(() => { setQuantity("1"); setState("idle"); setMsg(""); }, [variantId]);

  async function onClick(buyNow = false) {
    if (!valid) { setState("error"); setMsg(`Chọn từ 1 đến ${maxQty} ${unit || "cái"}.`); notify(`Chọn từ 1 đến ${maxQty} ${unit || "cái"}.`, "error"); return; }
    setState("loading");
    try {
      const destination = buyNow && productSlug ? `/checkout?buy_now=${encodeURIComponent(variantId)}&qty=${chosen}&product=${encodeURIComponent(productSlug)}` : window.location.pathname + window.location.search;
      const me = await api.me();
      if (!me.user) {
        window.location.assign(`/login?next=${encodeURIComponent(destination)}`);
        return;
      }
      if (buyNow && productSlug) { window.location.assign(destination); return; }
      await api.addToCart(variantId, chosen);
      setState("done");
      setMsg(`Đã thêm ${chosen} ${unit || "cái"} vào giỏ`);
    } catch (e) {
      setState("error");
      setMsg(e instanceof Error ? e.message : "Lỗi");
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label className="text-sm text-ink-muted">Số lượng ({unit || "cái"})</label>
      <div className="flex w-fit items-center rounded-full border border-line bg-paper">
        <button type="button" aria-label="Giảm số lượng" disabled={state === "loading" || !valid || chosen <= 1} onClick={() => setQuantity(String(chosen - 1))} className="min-h-10 min-w-10 rounded-l-full text-lg text-forest hover:bg-forest/10 disabled:opacity-40">−</button>
        <input aria-label={`Số lượng ${unit || "cái"}`} type="number" min={1} max={maxQty} step={1} inputMode="numeric" value={quantity} onChange={e => { setQuantity(e.target.value); setMsg(""); }} className="w-16 bg-transparent text-center text-sm outline-none" />
        <button type="button" aria-label="Tăng số lượng" disabled={state === "loading" || !valid || chosen >= maxQty} onClick={() => setQuantity(String(chosen + 1))} className="min-h-10 min-w-10 rounded-r-full text-lg text-forest hover:bg-forest/10 disabled:opacity-40">+</button>
      </div>
      <div className="grid grid-cols-2 gap-2">
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={state === "loading" || maxQty === 0}
        className="rounded-full bg-forest px-3 py-2.5 text-xs sm:text-sm font-medium text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-forest-deep hover:shadow-md disabled:opacity-60 disabled:hover:translate-y-0"
      >
        {state === "loading" ? "Đang xử lý…" : "Thêm vào giỏ"}
      </button>
      {productSlug && <button type="button" onClick={() => void onClick(true)} disabled={state === "loading" || maxQty === 0} className="rounded-full border border-forest bg-paper px-3 py-2.5 text-xs sm:text-sm font-semibold text-forest hover:bg-forest/10 disabled:opacity-60">Mua ngay</button>}
      </div>
      {(msg || !valid) && (
        <p role={!valid || state === "error" ? "alert" : "status"} className={`text-xs ${!valid || state === "error" ? "text-danger" : "text-moss"}`}>{!valid ? maxQty > 0 ? `Chọn từ 1 đến ${maxQty} ${unit || "cái"}.` : "Sản phẩm hiện đã hết hàng." : msg}</p>
      )}
    </div>
  );
}
