"use client";

import { useEffect, useState } from "react";
import { notify } from "@/lib/notifications";
import { api } from "@/lib/api-client";
import { saveBuyNowPrintData, type BuyNowPrintData } from "@/lib/buy-now-print";

export type PurchaseController = {
  state: "idle" | "loading" | "done" | "error";
  msg: string;
  quantity: string;
  setQuantity: (value: string) => void;
  clearMsg: () => void;
  maxQty: number;
  chosen: number;
  valid: boolean;
  submit: (buyNow?: boolean) => Promise<void>;
};

export function useProductPurchase({
  variantId,
  availableQty,
  unit,
  productSlug,
  resolvePrintPayload,
}: {
  variantId: string;
  availableQty: number;
  unit: string;
  productSlug?: string;
  /** Returns validated print payload or `{ ok: false }` after showing inline error + scrolling/focusing. */
  resolvePrintPayload?: () => { ok: true; data: BuyNowPrintData } | { ok: false };
}): PurchaseController {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");
  const [quantity, setQuantity] = useState("1");
  const maxQty = Math.min(99, Math.max(0, availableQty));
  const chosen = Number(quantity);
  const valid = /^\d+$/.test(quantity) && Number.isInteger(chosen) && chosen >= 1 && chosen <= maxQty;

  useEffect(() => {
    setQuantity("1");
    setState("idle");
    setMsg("");
  }, [variantId]);

  async function submit(buyNow = false) {
    if (!valid) {
      const errText = maxQty > 0 ? `Chọn từ 1 đến ${maxQty} ${unit || "cái"}.` : "Sản phẩm hiện đã hết hàng.";
      setState("error");
      setMsg(errText);
      notify(errText, "error");
      return;
    }
    let printData: BuyNowPrintData = {};
    if (resolvePrintPayload) {
      const check = resolvePrintPayload();
      if (!check.ok) {
        return;
      }
      printData = check.data;
    }
    setState("loading");
    setMsg("");
    try {
      const destination =
        buyNow && productSlug
          ? `/checkout?buy_now=${encodeURIComponent(variantId)}&qty=${chosen}&product=${encodeURIComponent(productSlug)}`
          : window.location.pathname + window.location.search;
      await api.me();
      if (buyNow && productSlug) {
        saveBuyNowPrintData(variantId, printData);
        window.location.assign(destination);
        return;
      }
      await api.addToCart(variantId, chosen, printData);
      setState("done");
      setMsg(`Đã thêm ${chosen} ${unit || "cái"} vào giỏ`);
    } catch (e) {
      setState("error");
      setMsg(e instanceof Error ? e.message : "Lỗi");
    }
  }

  return {
    state,
    msg,
    quantity,
    setQuantity,
    clearMsg: () => setMsg(""),
    maxQty,
    chosen,
    valid,
    submit,
  };
}

export function AddToCartButton({
  variantId,
  availableQty,
  unit,
  productSlug,
  purchase,
}: {
  variantId: string;
  availableQty: number;
  unit: string;
  productSlug?: string;
  purchase?: PurchaseController;
}) {
  const internal = useProductPurchase({ variantId, availableQty, unit, productSlug });
  const ctrl = purchase ?? internal;
  const { state, msg, quantity, setQuantity, clearMsg, maxQty, chosen, valid, submit } = ctrl;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="text-sm text-ink-muted">Số lượng ({unit || "cái"})</label>
        <div className="flex w-fit items-center rounded-full border border-line bg-paper">
          <button
            type="button"
            aria-label="Giảm số lượng"
            disabled={state === "loading" || !valid || chosen <= 1}
            onClick={() => setQuantity(String(chosen - 1))}
            className="min-h-10 min-w-10 rounded-l-full text-lg text-forest hover:bg-forest/10 disabled:opacity-40"
          >
            −
          </button>
          <input
            aria-label={`Số lượng ${unit || "cái"}`}
            type="number"
            min={1}
            max={maxQty}
            step={1}
            inputMode="numeric"
            value={quantity}
            onChange={(e) => {
              setQuantity(e.target.value);
              clearMsg();
            }}
            className="w-16 bg-transparent text-center text-sm font-medium outline-none"
          />
          <button
            type="button"
            aria-label="Tăng số lượng"
            disabled={state === "loading" || !valid || chosen >= maxQty}
            onClick={() => setQuantity(String(chosen + 1))}
            className="min-h-10 min-w-10 rounded-r-full text-lg text-forest hover:bg-forest/10 disabled:opacity-40"
          >
            +
          </button>
        </div>
      </div>
      <div className={productSlug ? "grid grid-cols-2 gap-2.5" : "flex"}>
        <button
          type="button"
          onClick={() => void submit(false)}
          disabled={state === "loading" || maxQty === 0}
          className={
            productSlug
              ? "min-h-11 rounded-full border border-forest bg-paper px-4 py-2.5 text-xs sm:text-sm font-semibold text-forest transition duration-200 hover:bg-forest/10 disabled:opacity-60"
              : "min-h-11 w-full rounded-full bg-forest px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-forest-deep hover:shadow-md disabled:opacity-60 disabled:hover:translate-y-0"
          }
        >
          {state === "loading" ? "Đang xử lý…" : "Thêm vào giỏ"}
        </button>
        {productSlug && (
          <button
            type="button"
            onClick={() => void submit(true)}
            disabled={state === "loading" || maxQty === 0}
            className="min-h-11 rounded-full bg-forest px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-forest-deep hover:shadow-md disabled:opacity-60 disabled:hover:translate-y-0"
          >
            {state === "loading" ? "Đang xử lý…" : "Mua ngay"}
          </button>
        )}
      </div>
      {(msg || !valid) && (
        <p
          role={!valid || state === "error" ? "alert" : "status"}
          className={`text-xs ${!valid || state === "error" ? "text-danger" : "text-moss"}`}
        >
          {!valid ? (maxQty > 0 ? `Chọn từ 1 đến ${maxQty} ${unit || "cái"}.` : "Sản phẩm hiện đã hết hàng.") : msg}
        </p>
      )}
    </div>
  );
}
