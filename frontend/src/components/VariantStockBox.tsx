"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { api, type ComboComponentDto } from "@/lib/api-client";
import { sanitizeClientPrintText, type BuyNowPrintData } from "@/lib/buy-now-print";
import { saleInfo } from "@/lib/product-pricing";
import { formatVnd } from "@/lib/format";
import { AddToCartButton, useProductPurchase } from "./AddToCartButton";
import { FreeShipZones } from "./FreeShipZones";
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

function componentDisplayName(comp: ComboComponentDto, duplicateNames: Set<string>): string {
  if (
    duplicateNames.has(comp.product_name) &&
    comp.variant_title &&
    comp.variant_title !== "Mặc định" &&
    comp.variant_title !== "Combo"
  ) {
    return `${comp.product_name} (${comp.variant_title})`;
  }
  return comp.product_name;
}

export function VariantStockBox({
  productId,
  productSlug,
  initial,
  isCombo = false,
  requiresPrintText = false,
  printTextMaxLength = 30,
  comboComponents = [],
}: {
  productId: string;
  productSlug: string;
  initial: StockRow[];
  isCombo?: boolean;
  requiresPrintText?: boolean;
  printTextMaxLength?: number;
  comboComponents?: ComboComponentDto[];
}) {
  const [rows, setRows] = useState(initial);
  const [selected, setSelected] = useState(initial.find((r) => r.is_active)?.variant_id ?? "");
  const baseInputId = useId();

  // Print text states (single product or combo components)
  const [singlePrintText, setSinglePrintText] = useState("");
  const [singlePrintError, setSinglePrintError] = useState("");
  const singleInputRef = useRef<HTMLInputElement | null>(null);

  const [comboTexts, setComboTexts] = useState<Record<string, string>>({});
  const [comboErrors, setComboErrors] = useState<Record<string, string>>({});
  const comboInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const optionsAreaRef = useRef<HTMLDivElement | null>(null);
  const inPageBuyRef = useRef<HTMLDivElement | null>(null);
  const [inPageBuyVisible, setInPageBuyVisible] = useState(true);
  const [stickySuppressed, setStickySuppressed] = useState(false);
  const suppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const printComponents = useMemo(
    () => (isCombo ? comboComponents.filter((c) => c.requires_print_text) : []),
    [isCombo, comboComponents],
  );

  const duplicatePrintNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of printComponents) {
      counts.set(c.product_name, (counts.get(c.product_name) ?? 0) + 1);
    }
    return new Set(
      Array.from(counts.entries())
        .filter(([, count]) => count > 1)
        .map(([name]) => name),
    );
  }, [printComponents]);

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

  useEffect(() => {
    const target = inPageBuyRef.current;
    if (!target) return;
    if (typeof IntersectionObserver === "undefined") {
      setInPageBuyVisible(false);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const intersecting = entry.isIntersecting;
        setInPageBuyVisible(intersecting);
        if (intersecting) {
          setStickySuppressed(false);
          if (suppressTimerRef.current) {
            clearTimeout(suppressTimerRef.current);
            suppressTimerRef.current = null;
          }
        }
      },
      { threshold: 0 },
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
      if (suppressTimerRef.current) {
        clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = null;
      }
    };
  }, []);

  function preferredScrollBehavior(): ScrollBehavior {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return "auto";
    }
    return "smooth";
  }

  function scrollToElement(
    el: HTMLElement | null | undefined,
    block: ScrollLogicalPosition = "center",
  ) {
    if (!el) return;
    el.scrollIntoView({ behavior: preferredScrollBehavior(), block });
  }

  function focusInput(el: HTMLInputElement | null | undefined) {
    if (!el) return;
    scrollToElement(el, "center");
    el.focus({ preventScroll: true });
  }

  function resolvePrintPayload(): { ok: true; data: BuyNowPrintData } | { ok: false } {
    if (!isCombo) {
      if (!requiresPrintText) {
        return { ok: true, data: {} };
      }
      const cleaned = sanitizeClientPrintText(singlePrintText);
      const maxLen = Math.max(1, Math.min(100, printTextMaxLength || 30));
      if (!cleaned) {
        setSinglePrintError("Vui lòng nhập nội dung cần in");
        focusInput(singleInputRef.current);
        return { ok: false };
      }
      if (cleaned.length > maxLen) {
        setSinglePrintError(`Nội dung cần in tối đa ${maxLen} ký tự.`);
        focusInput(singleInputRef.current);
        return { ok: false };
      }
      setSinglePrintError("");
      return { ok: true, data: { print_text: cleaned } };
    }

    if (printComponents.length === 0) {
      return { ok: true, data: {} };
    }
    const nextErrors: Record<string, string> = {};
    const payloadMap: Record<string, string> = {};
    let firstInvalidId: string | null = null;
    for (const comp of printComponents) {
      const cleaned = sanitizeClientPrintText(comboTexts[comp.component_id] ?? "");
      const maxLen = Math.max(1, Math.min(100, comp.print_text_max_length || 30));
      if (!cleaned) {
        nextErrors[comp.component_id] = "Vui lòng nhập nội dung cần in";
        if (!firstInvalidId) firstInvalidId = comp.component_id;
      } else if (cleaned.length > maxLen) {
        nextErrors[comp.component_id] = `Nội dung cần in tối đa ${maxLen} ký tự.`;
        if (!firstInvalidId) firstInvalidId = comp.component_id;
      } else {
        payloadMap[comp.component_id] = cleaned;
      }
    }
    setComboErrors(nextErrors);
    if (firstInvalidId) {
      focusInput(comboInputRefs.current[firstInvalidId]);
      return { ok: false };
    }
    return { ok: true, data: { combo_print_texts: payloadMap } };
  }

  const purchase = useProductPurchase({
    variantId: current?.variant_id ?? "",
    availableQty: current?.cached_available_qty ?? 0,
    unit: isCombo ? "combo" : current?.unit || "cái",
    productSlug,
    resolvePrintPayload,
  });

  function handleStickyAction() {
    setStickySuppressed(true);
    if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = setTimeout(() => {
      suppressTimerRef.current = null;
      const el = inPageBuyRef.current;
      if (el && typeof window !== "undefined") {
        const rect = el.getBoundingClientRect();
        setInPageBuyVisible(rect.bottom > 0 && rect.top < window.innerHeight);
      }
      setStickySuppressed(false);
    }, 750);

    const needsPrint = (!isCombo && requiresPrintText) || (isCombo && printComponents.length > 0);
    if (needsPrint) {
      const check = resolvePrintPayload();
      if (!check.ok) {
        return;
      }
    }

    const area = optionsAreaRef.current;
    const buyBlock = inPageBuyRef.current;
    if (
      area &&
      typeof window !== "undefined" &&
      area.getBoundingClientRect().height <= window.innerHeight * 0.85
    ) {
      scrollToElement(area, "center");
    } else {
      scrollToElement(buyBlock ?? area, "center");
    }
  }

  const showStickyBar = !inPageBuyVisible && !stickySuppressed;
  const singleMaxLen = Math.max(1, Math.min(100, printTextMaxLength || 30));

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
            <FreeShipZones />
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
              {isLowStock ? (
                <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-danger">
                  Sắp hết – chỉ còn {current.cached_available_qty} {isCombo ? "combo" : current.unit || "cái"}
                </span>
              ) : current.cached_available_qty > 0 ? (
                <span>
                  Còn {current.cached_available_qty} {isCombo ? "combo" : `${current.unit || "cái"} · ${current.title}`}
                </span>
              ) : (
                <span className="font-medium text-danger">Hết hàng</span>
              )}
              {!isCombo && current.nearest_expiry_date ? (
                <span>· HSD gần nhất {current.nearest_expiry_date}</span>
              ) : null}
            </div>
          </div>
        )}

        {isCombo && comboComponents.length > 0 && (
          <div>
            <p className="text-sm font-medium text-ink">Combo gồm:</p>
            <ul className="mt-2 space-y-2 text-sm">
              {comboComponents.map((comp) => (
                <li key={comp.component_id} className="flex items-center gap-2.5">
                  {comp.image ? (
                    <img
                      src={comp.image}
                      alt=""
                      className="h-9 w-9 shrink-0 rounded border border-line object-cover"
                    />
                  ) : null}
                  <Link href={`/p/${comp.product_slug}`} className="text-ink hover:text-forest hover:underline">
                    {comp.product_name}
                    {comp.variant_title && comp.variant_title !== "Mặc định" && comp.variant_title !== "Combo"
                      ? ` (${comp.variant_title})`
                      : ""}
                  </Link>
                  <span className="font-medium text-ink-muted">× {comp.qty}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div ref={optionsAreaRef} className="space-y-4">
          {!isCombo && (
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
          )}

          {!isCombo && requiresPrintText && (
            <div>
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor={`${baseInputId}-single`} className="text-sm font-medium text-ink">
                  Nội dung cần in
                </label>
                <span className="text-xs text-ink-muted">
                  {singlePrintText.length}/{singleMaxLen}
                </span>
              </div>
              <input
                id={`${baseInputId}-single`}
                ref={singleInputRef}
                type="text"
                required
                maxLength={singleMaxLen}
                placeholder="VD: Mướp - 0912xxxxxx"
                value={singlePrintText}
                aria-invalid={Boolean(singlePrintError)}
                onChange={(e) => {
                  setSinglePrintText(e.target.value);
                  if (singlePrintError) setSinglePrintError("");
                }}
                className={`mt-1.5 w-full rounded-lg border bg-paper px-3 py-2 text-sm outline-none transition focus:border-forest focus:ring-2 focus:ring-forest/15 ${
                  singlePrintError ? "border-danger" : "border-line"
                }`}
              />
              {singlePrintError && (
                <p role="alert" className="mt-1 text-xs text-danger">
                  {singlePrintError}
                </p>
              )}
              <p className="mt-1 text-xs text-ink-muted">
                Hàng in theo yêu cầu không đổi trả, trừ lỗi từ shop.
              </p>
            </div>
          )}

          {isCombo && printComponents.length > 0 && (
            <div className="space-y-3">
              {printComponents.map((comp) => {
                const inputId = `${baseInputId}-${comp.component_id}`;
                const label =
                  printComponents.length === 1
                    ? "Nội dung cần in"
                    : `Nội dung cần in cho ${componentDisplayName(comp, duplicatePrintNames)}`;
                const maxLen = Math.max(1, Math.min(100, comp.print_text_max_length || 30));
                const val = comboTexts[comp.component_id] ?? "";
                const err = comboErrors[comp.component_id] ?? "";
                return (
                  <div key={comp.component_id}>
                    <div className="flex items-baseline justify-between gap-2">
                      <label htmlFor={inputId} className="text-sm font-medium text-ink">
                        {label}
                      </label>
                      <span className="text-xs text-ink-muted">
                        {val.length}/{maxLen}
                      </span>
                    </div>
                    <input
                      id={inputId}
                      ref={(el) => {
                        comboInputRefs.current[comp.component_id] = el;
                      }}
                      type="text"
                      required
                      maxLength={maxLen}
                      placeholder="VD: Mướp - 0912xxxxxx"
                      value={val}
                      aria-invalid={Boolean(err)}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setComboTexts((prev) => ({ ...prev, [comp.component_id]: nextVal }));
                        if (err) {
                          setComboErrors((prev) => ({ ...prev, [comp.component_id]: "" }));
                        }
                      }}
                      className={`mt-1.5 w-full rounded-lg border bg-paper px-3 py-2 text-sm outline-none transition focus:border-forest focus:ring-2 focus:ring-forest/15 ${
                        err ? "border-danger" : "border-line"
                      }`}
                    />
                    {err && (
                      <p role="alert" className="mt-1 text-xs text-danger">
                        {err}
                      </p>
                    )}
                  </div>
                );
              })}
              <p className="text-xs text-ink-muted">
                Hàng in theo yêu cầu không đổi trả, trừ lỗi từ shop.
              </p>
            </div>
          )}

          <div ref={inPageBuyRef}>
            {current &&
              (current.cached_available_qty > 0 ? (
                <AddToCartButton
                  productSlug={productSlug}
                  variantId={current.variant_id}
                  availableQty={current.cached_available_qty}
                  unit={isCombo ? "combo" : current.unit}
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
        </div>
      </div>

      <MobileStickyBuyBar
        visible={showStickyBar}
        variant={current}
        quantity={purchase.valid ? purchase.chosen : 1}
        loading={purchase.state === "loading"}
        onAddToCart={handleStickyAction}
        onBuyNow={handleStickyAction}
      />
    </>
  );
}
