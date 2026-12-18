"use client";
import {measure,onOrder,checkoutHeaders} from "@/lib/marketing";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  api,
  type CartItemDto,
  type CheckoutQuote,
  type CheckoutResponse,
  type ComboComponentDto,
} from "@/lib/api-client";
import {
  groupOrderItems,
  readBuyNowPrintData,
  sanitizeClientPrintText,
  saveBuyNowPrintData,
} from "@/lib/buy-now-print";
import { CheckoutRegion, useCheckoutRegion } from "@/components/CheckoutRegion";
import { formatVnd } from "@/lib/format";
import { deliveryAddressError } from "@/lib/address";
import { notify, dismissNoticeByKey } from "@/lib/notifications";
import { contactPhoneError } from "@/lib/phone";
import { useVisiblePolling } from "@/lib/use-visible-polling";
import { ORDER_STATUS_LABEL, PAYMENT_STATUS_LABEL, notifyPaymentChange } from "@/lib/order-status";

function newIdempotencyKey(storageKey: string): string {
  if (typeof window !== "undefined") {
    const pending = sessionStorage.getItem(storageKey);
    if (pending) return pending;
  }
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<p>Đang tải thanh toán…</p>}>
      <CheckoutRoute />
    </Suspense>
  );
}

function CheckoutRoute() {
  const query = useSearchParams().toString();
  return <CheckoutForm key={query} query={query} />;
}

function CheckoutForm({ query }: { query: string }) {
  const params = new URLSearchParams(query);
  const resumeId = params.get("order_id");
  const variantId = params.get("buy_now");
  const qty = Number(params.get("qty"));
  const productSlug = params.get("product") ?? "";
  const direct = variantId !== null;
  const initialPrint = readBuyNowPrintData(variantId);
  const [directPrintText, setDirectPrintText] = useState(initialPrint.print_text ?? "");
  const [directComboPrintTexts, setDirectComboPrintTexts] = useState<Record<string, string>>(
    initialPrint.combo_print_texts ?? {},
  );
  const [directPrintError, setDirectPrintError] = useState("");
  const storageKey = direct
    ? `pethome_pending_checkout:buy-${variantId}-${qty}`
    : "pethome_pending_checkout";

  const [selection, setSelection] = useState<{
    name: string;
    title: string;
    price: number;
    isCombo: boolean;
    requiresPrintText: boolean;
    printTextMaxLength: number;
    comboComponents: ComboComponentDto[];
  } | null>(null);
  const [selectionError, setSelectionError] = useState("");
  const [cartSummaryItems, setCartSummaryItems] = useState<CartItemDto[]>([]);

  useEffect(() => {
    if (!direct) return;
    let alive = true;
    if (!variantId || !productSlug || !Number.isInteger(qty) || qty < 1 || qty > 99) {
      setSelectionError("Thông tin mua ngay không hợp lệ. Vui lòng chọn lại sản phẩm.");
      return;
    }
    api
      .getProductBySlug(productSlug)
      .then((product) => {
        const variant = product.variants.find((v) => v.id === variantId && v.is_active);
        if (product.status !== "active" || !variant || variant.cached_available_qty < qty) {
          throw new Error("Sản phẩm không còn đủ số lượng. Vui lòng chọn lại.");
        }
        if (alive) {
          setSelection({
            name: product.name,
            title: variant.title,
            price: variant.price,
            isCombo: Boolean(product.is_combo),
            requiresPrintText: Boolean(product.requires_print_text),
            printTextMaxLength: product.print_text_max_length ?? 30,
            comboComponents: product.combo_components ?? [],
          });
        }
      })
      .catch((e) => {
        if (alive) setSelectionError(e instanceof Error ? e.message : "Không tải được sản phẩm.");
      });
    return () => {
      alive = false;
    };
  }, [direct, variantId, productSlug, qty]);

  const [idempotencyKey, setIdempotencyKey] = useState(() => newIdempotencyKey(storageKey));
  const edited = useRef({ name: false, phone: false, email: false, address: false });
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [address, setAddress] = useState("");
  const region = useCheckoutRegion();
  const { prefill: prefillRegion } = region;
  const [paymentMethod, setPaymentMethod] = useState<"cod" | "vietqr">("cod");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [phoneError, setPhoneError] = useState("");
  const [nameError, setNameError] = useState("");
  const [addressError, setAddressError] = useState("");
  const [result, setResult] = useState<CheckoutResponse | null>(null);
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [promo, setPromo] = useState("");
  const [promoError, setPromoError] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [onlineAvailable, setOnlineAvailable] = useState(false);
  const [paymentPrepared, setPaymentPrepared] = useState(false);

  useEffect(() => {
    if (resumeId) {
      api
        .getOrder(resumeId)
        .then(setResult)
        .catch((e) => setError(e instanceof Error ? e.message : "Không tải được đơn hàng."));
      return;
    }
    const pending = sessionStorage.getItem(storageKey);
    if (pending) {
      api
        .recoverCheckout(pending)
        .then((order) => {
          setResult(order);
          if (!direct) {
            window.dispatchEvent(new CustomEvent("petshop:cart", { detail: { item_count: 0 } }));
          }
          sessionStorage.removeItem(storageKey);
          sessionStorage.setItem("pethome_latest_order_id", order.id);
        })
        .catch(() => {});
    }
  }, [direct, resumeId, storageKey]);

  useEffect(() => {
    api
      .checkoutMethods()
      .then((r) => setOnlineAvailable(r.methods.some((m) => m.id === "vietqr" && m.available)))
      .catch(() => {});
  }, []);

  const [paymentSyncError, setPaymentSyncError] = useState("");
  const waitingForPayment =
    !!result
    && result.payment_method === "vietqr"
    && result.status === "pending"
    && !["paid", "overpaid", "refunded"].includes(result.payment_status);

  useVisiblePolling(
    result?.id ?? "",
    waitingForPayment,
    result?.qr_code_url ? 3000 : 1000,
    async (isCurrent) => {
      if (!result) return;
      try {
        const response = await api.getOrderPayment(result.id);
        if (!isCurrent()) return;
        if (response.payment_status) notifyPaymentChange(result, response);
        setPaymentSyncError("");
        setPaymentPrepared(Boolean(response.checkout_url));
        setResult((current) =>
          current?.id === result.id
            ? {
                ...current,
                status: response.order_status ?? current.status,
                payment_status: response.payment_status ?? current.payment_status,
                reservation_expires_at: response.reservation_expires_at,
                qr_code_url: response.qr_code_url,
              }
            : current,
        );
      } catch {
        if (isCurrent()) {
          setPaymentSyncError(
            "Chưa cập nhật được kết quả. Hệ thống sẽ tự kiểm tra lại khi có kết nối.",
          );
        }
      }
    },
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      let me;
      try {
        me = await api.me();
        if (!active) return;
        setSessionReady(true);
      } catch {
        return;
      }
      if (!direct && !resumeId) {
        api
          .getCart()
          .then((c) => {
            if (active) setCartSummaryItems(c.items);
          })
          .catch(() => {});
      }
      const user = me.user;
      if (!user) return;
      if (!edited.current.name) setName(user.full_name || "");
      if (!edited.current.phone) setPhone(user.phone || "");
      if (!edited.current.email) setEmail(user.email || "");
      try {
        const addrs = await api.listAddresses();
        if (!active) return;
        const saved = addrs.find((a) => a.is_default) ?? addrs[0];
        if (!saved) return;
        if (!edited.current.name) setName(saved.recipient_name || user.full_name || "");
        if (!edited.current.phone) setPhone(saved.recipient_phone || user.phone || "");
        if (!edited.current.address) prefillRegion(saved.province_name, saved.district_name);
        if (!edited.current.address) {
          setAddress(
            saved.full_address
              || [saved.street_address, saved.ward_name, saved.district_name, saved.province_name]
                .filter(Boolean)
                .join(", "),
          );
        }
      } catch {
        // Ignore address book failure
      }
    })();
    return () => {
      active = false;
    };
  }, [prefillRegion, direct, resumeId]);

  const fallbackSubtotal = useMemo(() => {
    if (direct) return selection ? selection.price * qty : 0;
    return cartSummaryItems.reduce(
      (sum, item) => sum + (item.unit_price != null ? item.unit_price * item.qty : 0),
      0,
    );
  }, [direct, selection, qty, cartSummaryItems]);

  const started=useRef(false);
  useEffect(()=>{
    if(result){onOrder(result);return;}
    if(started.current||resumeId)return;
    const items=direct?(selection&&variantId?[{item_id:variantId,price:selection.price,quantity:qty}]:[]):
      cartSummaryItems.map(i=>({item_id:i.variant_id,price:i.unit_price??0,quantity:i.qty}));
    if(!items.length)return;
    started.current=true;
    measure("begin_checkout",items);
  },[result,resumeId,direct,selection,variantId,qty,cartSummaryItems]);

  // Background live pricing preview whenever region, promo, or items are ready
  const shippingFieldsJson = JSON.stringify(region.shippingFields);
  useEffect(() => {
    if (!sessionReady || result || resumeId) return;
    if (!region.province && !region.catalogError) {
      setQuote(null);
      return;
    }
    if (direct && (!selection || !variantId)) return;
    if (!direct && cartSummaryItems.length === 0) return;

    let previewDirectItems:
      | Array<{
          variant_id: string;
          qty: number;
          print_text?: string;
          combo_print_texts?: Record<string, string>;
        }>
      | undefined;

    if (direct && variantId && selection) {
      if (!selection.isCombo && selection.requiresPrintText) {
        const cleaned = sanitizeClientPrintText(directPrintText) || "Preview";
        previewDirectItems = [{ variant_id: variantId, qty, print_text: cleaned }];
      } else if (selection.isCombo) {
        const reqComps = selection.comboComponents.filter((c) => c.requires_print_text);
        if (reqComps.length > 0) {
          const map: Record<string, string> = {};
          for (const c of reqComps) {
            map[c.component_id] =
              sanitizeClientPrintText(directComboPrintTexts[c.component_id] ?? "") || "Preview";
          }
          previewDirectItems = [{ variant_id: variantId, qty, combo_print_texts: map }];
        } else {
          previewDirectItems = [{ variant_id: variantId, qty }];
        }
      } else {
        previewDirectItems = [{ variant_id: variantId, qty }];
      }
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      setQuoting(true);
      setPromoError("");
      api
        .quoteCheckout({
          idempotency_key: idempotencyKey,
          customer_name: name.trim() || "Khách hàng",
          customer_phone: !contactPhoneError(phone) ? phone.trim() : "0901234567",
          shipping_address: JSON.parse(shippingFieldsJson),
          payment_method: paymentMethod,
          promo_code: promo.trim() || undefined,
          items: previewDirectItems,
        })
        .then((qRes) => {
          if (!cancelled) {
            setQuote(qRes);
            setPromoError("");
          }
        })
        .catch((err) => {
          if (!cancelled) {
            if (promo.trim()) {
              setPromoError(err instanceof Error ? err.message : "Mã giảm giá không hợp lệ.");
            }
          }
        })
        .finally(() => {
          if (!cancelled) setQuoting(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    sessionReady,
    result,
    resumeId,
    region.province,
    region.catalogError,
    shippingFieldsJson,
    promo,
    paymentMethod,
    direct,
    variantId,
    qty,
    selection,
    directPrintText,
    directComboPrintTexts,
    cartSummaryItems.length,
    idempotencyKey,
    name,
    phone,
  ]);

  function validateDirectPrint():
    | { ok: true; print_text?: string; combo_print_texts?: Record<string, string> }
    | { ok: false } {
    if (!direct || !selection) return { ok: true };
    if (!selection.isCombo) {
      if (!selection.requiresPrintText) return { ok: true };
      const cleaned = sanitizeClientPrintText(directPrintText);
      if (!cleaned) {
        setDirectPrintError("Vui lòng nhập nội dung cần in");
        return { ok: false };
      }
      setDirectPrintError("");
      return { ok: true, print_text: cleaned };
    }
    const reqComps = selection.comboComponents.filter((c) => c.requires_print_text);
    if (reqComps.length === 0) return { ok: true };
    const outMap: Record<string, string> = {};
    for (const c of reqComps) {
      const cleaned = sanitizeClientPrintText(directComboPrintTexts[c.component_id] ?? "");
      if (!cleaned) {
        setDirectPrintError("Vui lòng nhập nội dung cần in");
        return { ok: false };
      }
      outMap[c.component_id] = cleaned;
    }
    setDirectPrintError("");
    return { ok: true, combo_print_texts: outMap };
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!region.catalogError && !region.province) {
      setError(
        region.provinces.length
          ? "Vui lòng chọn tỉnh/thành phố."
          : "Đang tải danh mục tỉnh/thành phố. Vui lòng chờ.",
      );
      e.currentTarget.querySelector<HTMLSelectElement>('[name="shipping_province"]')?.focus();
      return;
    }
    const invalidName = name.trim() ? "" : "Vui lòng nhập họ tên người nhận.";
    const invalidPhone = contactPhoneError(phone);
    const invalidAddress = deliveryAddressError(address);
    const emailControl = (e.currentTarget as HTMLFormElement).elements.namedItem("customer_email");
    const invalidEmail =
      emailControl instanceof HTMLInputElement && emailControl.validity.typeMismatch
        ? "Vui lòng nhập địa chỉ email hợp lệ."
        : "";
    setEmailError(invalidEmail);
    setNameError(invalidName);
    setPhoneError(invalidPhone);
    setAddressError(invalidAddress);
    setError("");
    const issues = [invalidName, invalidPhone, invalidEmail, invalidAddress].filter(Boolean);
    if (issues.length) {
      notify(
        issues.length > 1
          ? `Có ${issues.length} mục cần kiểm tra. Vui lòng sửa các ô được đánh dấu bên dưới.`
          : issues[0],
        "error",
        "checkout-validation",
      );
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus(),
      );
      return;
    }
    if (direct && !selection) {
      notify(selectionError || "Đang tải sản phẩm. Vui lòng chờ.", "error");
      return;
    }
    const directPrint = validateDirectPrint();
    if (!directPrint.ok) {
      return;
    }
    dismissNoticeByKey("checkout-validation");
    setLoading(true);
    setError("");
    try {
      await api.me();
      const body = {
        idempotency_key: idempotencyKey,
        customer_name: name.trim(),
        customer_phone: phone.trim(),
        customer_email: email.trim() || undefined,
        shipping_address: { full_address: address.trim(), ...region.shippingFields },
        payment_method: paymentMethod,
        promo_code: promo.trim() || undefined,
        items:
          direct && variantId
            ? [
                {
                  variant_id: variantId,
                  qty,
                  ...(directPrint.print_text ? { print_text: directPrint.print_text } : {}),
                  ...(directPrint.combo_print_texts
                    ? { combo_print_texts: directPrint.combo_print_texts }
                    : {}),
                },
              ]
            : undefined,
      };
      const freshQuote = await api.quoteCheckout(body);
      setQuote(freshQuote);
      sessionStorage.setItem(storageKey, idempotencyKey);
      const out = await api.checkout({ ...body, quote_id: freshQuote.quote_id },checkoutHeaders());
      sessionStorage.removeItem(storageKey);
      if (direct && variantId) saveBuyNowPrintData(variantId, null);
      sessionStorage.setItem("pethome_latest_order_id", out.id);
      setResult(out);
      if (!direct) {
        window.dispatchEvent(new CustomEvent("petshop:cart", { detail: { item_count: 0 } }));
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("không còn hợp lệ")) {
        sessionStorage.removeItem(storageKey);
        setIdempotencyKey(newIdempotencyKey("__fresh__"));
      }
      setError(err instanceof Error ? err.message : "Không đặt được đơn");
    } finally {
      setLoading(false);
    }
  }

  if (resumeId && !result) {
    return (
      <div className="mx-auto max-w-lg">
        <p role={error ? "alert" : "status"}>
          {error || "Đang tải thanh toán của đơn hàng…"}
        </p>
        <Link href="/account/orders" className="mt-4 inline-block text-forest underline">
          Về đơn hàng của tôi
        </Link>
      </div>
    );
  }

  if (result && waitingForPayment) {
    return (
      <section
        aria-label="Thanh toán bằng mã QR"
        className="mx-auto max-w-lg rounded-2xl border border-line bg-surface p-5 sm:p-7"
      >
        <h1 className="font-display text-3xl text-forest">Quét mã để thanh toán</h1>
        <p className="mt-2 text-sm text-ink-muted">
          Trang tự chuyển sang xác nhận thành công ngay sau khi nhận thanh toán.
        </p>
        <p className="mt-5 text-center text-sm text-ink-muted">Số tiền cần thanh toán</p>
        <p className="mt-1 text-center text-2xl font-semibold text-forest">
          {formatVnd(result.total_amount)}
        </p>
        {result.qr_code_url ? (
          <div className="mt-4 rounded-xl border border-line bg-white p-4">
            <img
              src={result.qr_code_url}
              alt="Mã QR thanh toán"
              className="mx-auto max-h-72 w-auto max-w-full"
            />
            <p className="mt-3 text-center text-sm text-ink-muted">
              Mở ứng dụng ngân hàng và quét mã để thanh toán đúng số tiền.
            </p>
          </div>
        ) : (
          <p role="status" className="mt-5 rounded-xl bg-paper p-4 text-center text-sm text-ink-muted">
            {paymentPrepared
              ? "Đơn này chưa có mã QR để hiển thị. Vui lòng liên hệ shop để được hỗ trợ."
              : "Đang tạo mã QR thanh toán…"}
          </p>
        )}
        <p role="status" aria-live="polite" className="mt-4 text-center text-sm text-forest">
          {PAYMENT_STATUS_LABEL[result.payment_status] ?? "Chưa thanh toán"} · Đang chờ xác nhận
        </p>
        {paymentSyncError && (
          <p role="status" className="mt-3 text-sm text-danger">
            {paymentSyncError}
          </p>
        )}
        <p className="mt-4 text-center text-sm text-ink-muted">
          Mã đơn: <strong className="font-mono text-ink">{result.order_code}</strong>
        </p>
        {result.items && result.items.length > 0 && <ConfirmedOrderItemsList items={result.items} />}
        {result.reservation_expires_at && (
          <p className="mt-2 text-center text-xs text-ink-muted">
            Thanh toán trước {new Date(result.reservation_expires_at).toLocaleString("vi-VN")}
          </p>
        )}
      </section>
    );
  }

  if (result) {
    const online = result.payment_method !== "cod";
    const title =
      result.status === "cancelled"
        ? "Đơn hàng đã hủy"
        : !online
          ? "Đặt hàng thành công"
          : result.payment_status === "paid"
            ? "Thanh toán thành công"
            : result.payment_status === "overpaid"
              ? "Đã nhận tiền, cần đối chiếu khoản dư"
              : result.payment_status === "refunded"
                ? "Đơn hàng đã hoàn tiền"
                : "Đơn hàng đang được xử lý";
    return (
      <div className="mx-auto max-w-lg">
        <h1 className="font-display text-3xl text-forest">{title}</h1>
        <p className="mt-3 text-ink-muted">
          Mã đơn: <strong className="font-mono text-lg text-ink">{result.order_code}</strong>
        </p>
        <p role="status" aria-live="polite" className="mt-1 text-sm text-ink-muted">
          Thanh toán {result.payment_method === "vietqr" ? "QR / Chuyển khoản" : "COD"}:{" "}
          {PAYMENT_STATUS_LABEL[result.payment_status] ?? "Đang kiểm tra"}
        </p>
        <p className="mt-1 text-sm text-ink-muted">
          Trạng thái đơn: {ORDER_STATUS_LABEL[result.status] ?? result.status}
        </p>
        <p className="mt-1 text-sm font-medium text-ink">{formatVnd(result.total_amount)}</p>
        {result.items && result.items.length > 0 && <ConfirmedOrderItemsList items={result.items} />}
        <div className="mt-8 flex flex-wrap gap-3 text-sm">
          <Link
            href={
              result.tracking_token
                ? `/track-order#token=${encodeURIComponent(result.tracking_token)}`
                : `/track-order?order_code=${encodeURIComponent(result.order_code)}&phone=${encodeURIComponent(result.customer_phone ?? phone)}`
            }
            className="rounded-full bg-forest px-4 py-2 font-medium text-white hover:bg-forest-deep"
          >
            Theo dõi đơn
          </Link>
          <Link href="/" className="rounded-full px-4 py-2 text-moss hover:underline">
            Về trang chủ
          </Link>
        </div>
      </div>
    );
  }

  const directReqPrintComps = selection?.isCombo
    ? selection.comboComponents.filter((c) => c.requires_print_text)
    : [];

  return (
    <div className="mx-auto max-w-lg">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="font-display text-3xl">Thanh toán</h1>
        <Link href="/cart" className="text-sm text-moss hover:underline">
          ← Giỏ hàng
        </Link>
      </div>

      {direct && (
        <section className="mt-4 rounded-2xl border border-line bg-surface p-4" aria-live="polite">
          {selection ? (
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-medium">{selection.name}</p>
                  <p className="text-sm text-ink-muted">
                    {!selection.isCombo ? `${selection.title} · ` : ""}SL: {qty}
                  </p>
                </div>
                <span className="shrink-0 font-medium text-ink">
                  {formatVnd(selection.price * qty)}
                </span>
              </div>
              {selection.isCombo && selection.comboComponents.length > 0 && (
                <ul className="space-y-0.5 text-xs text-ink-muted">
                  {selection.comboComponents.map((comp) => {
                    const cText = directComboPrintTexts[comp.component_id];
                    return (
                      <li key={comp.component_id}>
                        • {comp.product_name} × {comp.qty * qty}
                        {cText ? (
                          <span className="ml-1.5 font-medium text-forest">
                            · Nội dung in: <span className="text-ink">{cText}</span>
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
              {!selection.isCombo &&
                selection.requiresPrintText &&
                (directPrintText.trim() ? (
                  <p className="text-sm text-forest">
                    Nội dung in: <span className="font-medium text-ink">{directPrintText}</span>
                  </p>
                ) : (
                  <div className="pt-1">
                    <label className="block text-sm font-medium text-ink">
                      Nội dung cần in
                      <input
                        type="text"
                        maxLength={selection.printTextMaxLength}
                        placeholder="VD: Mướp - 0912xxxxxx"
                        value={directPrintText}
                        onChange={(e) => {
                          setDirectPrintText(e.target.value);
                          setDirectPrintError("");
                        }}
                        className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-1.5 text-sm outline-none focus:border-forest"
                      />
                    </label>
                  </div>
                ))}
              {selection.isCombo &&
                directReqPrintComps.some(
                  (c) => !(directComboPrintTexts[c.component_id] ?? "").trim(),
                ) && (
                  <div className="space-y-2 pt-1">
                    {directReqPrintComps.map((c) => (
                      <label key={c.component_id} className="block text-sm font-medium text-ink">
                        {directReqPrintComps.length === 1
                          ? "Nội dung cần in"
                          : `Nội dung cần in cho ${c.product_name}`}
                        <input
                          type="text"
                          maxLength={c.print_text_max_length}
                          placeholder="VD: Mướp - 0912xxxxxx"
                          value={directComboPrintTexts[c.component_id] ?? ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDirectComboPrintTexts((prev) => ({
                              ...prev,
                              [c.component_id]: val,
                            }));
                            setDirectPrintError("");
                          }}
                          className="mt-1 w-full rounded-lg border border-line bg-paper px-3 py-1.5 text-sm outline-none focus:border-forest"
                        />
                      </label>
                    ))}
                  </div>
                )}
              {directPrintError && (
                <p role="alert" className="text-xs text-danger">
                  {directPrintError}
                </p>
              )}
            </div>
          ) : (
            <p role={selectionError ? "alert" : "status"}>
              {selectionError || "Đang tải sản phẩm…"}
            </p>
          )}
        </section>
      )}

      {!direct && cartSummaryItems.length > 0 && (
        <section className="mt-4 rounded-2xl border border-line bg-surface p-4 text-sm">
          <h2 className="font-medium text-forest">Sản phẩm ({cartSummaryItems.length})</h2>
          <ul className="mt-2 divide-y divide-line">
            {cartSummaryItems.map((item) => (
              <li key={item.id} className="py-2 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-ink">
                      {item.product_name} × {item.qty}
                    </p>
                    {!item.is_combo && item.title && (
                      <p className="text-xs text-ink-muted">{item.title}</p>
                    )}
                    {item.print_text && (
                      <p className="mt-0.5 text-xs text-forest">
                        Nội dung in: <span className="font-medium text-ink">{item.print_text}</span>
                      </p>
                    )}
                    {item.is_combo && item.combo_components && item.combo_components.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-xs text-ink-muted">
                        {item.combo_components.map((comp) => {
                          const cText =
                            comp.print_text ?? item.combo_print_texts?.[comp.component_id];
                          return (
                            <li key={comp.component_id}>
                              • {comp.product_name} × {comp.qty * item.qty}
                              {cText ? (
                                <span className="ml-1.5 font-medium text-forest">
                                  · Nội dung in: <span className="text-ink">{cText}</span>
                                </span>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                  <span className="shrink-0 text-ink">
                    {item.unit_price != null ? formatVnd(item.unit_price * item.qty) : "—"}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <form noValidate onSubmit={onSubmit} className="mt-5 space-y-4">
        <fieldset disabled={loading} className="space-y-4">
          <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
            <h2 className="font-display text-lg text-forest">Thông tin nhận hàng</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
              <Field
                label="Họ tên"
                value={name}
                onChange={(value) => {
                  edited.current.name = true;
                  setName(value);
                  if (nameError) setNameError(value.trim() ? "" : "Vui lòng nhập họ tên người nhận.");
                }}
                required
                error={nameError}
                maxLength={150}
              />
              <Field
                label="Số điện thoại"
                value={phone}
                onChange={(value) => {
                  edited.current.phone = true;
                  setPhone(value);
                  if (phoneError) setPhoneError(contactPhoneError(value));
                }}
                required
                type="tel"
                error={phoneError}
                maxLength={20}
              />
            </div>
            <div className="mt-3">
              <CheckoutRegion region={region} onChange={() => {}} />
              <Field
                label="Địa chỉ cụ thể (số nhà, tên đường, phường/xã)"
                value={address}
                onChange={(value) => {
                  edited.current.address = true;
                  setAddress(value);
                  if (addressError) setAddressError(deliveryAddressError(value));
                }}
                required
                error={addressError}
                maxLength={255}
              />
            </div>
            <div className="mt-3">
              <Field
                label="Email nhận thông báo đơn"
                name="customer_email"
                value={email}
                onChange={(value) => {
                  edited.current.email = true;
                  setEmail(value);
                  setEmailError("");
                }}
                optional
                type="email"
                error={emailError}
                maxLength={255}
              />
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
            <fieldset className="space-y-2.5 text-sm">
              <legend className="font-medium text-forest">Hình thức thanh toán</legend>
              <label
                className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                  paymentMethod === "cod"
                    ? "border-forest bg-forest/5"
                    : "border-line bg-paper hover:border-forest/40"
                }`}
              >
                <input
                  type="radio"
                  name="payment"
                  checked={paymentMethod === "cod"}
                  onChange={() => setPaymentMethod("cod")}
                />
                <span className="font-medium text-ink">COD — Thanh toán khi nhận hàng</span>
              </label>
              {onlineAvailable && (
                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition ${
                    paymentMethod === "vietqr"
                      ? "border-forest bg-forest/5"
                      : "border-line bg-paper hover:border-forest/40"
                  }`}
                >
                  <input
                    type="radio"
                    name="payment"
                    checked={paymentMethod === "vietqr"}
                    onChange={() => setPaymentMethod("vietqr")}
                  />
                  <span className="font-medium text-ink">Chuyển khoản nhanh qua mã QR</span>
                </label>
              )}
            </fieldset>
          </section>

          <section
            aria-label="Chi tiết thanh toán"
            aria-live="polite"
            className="space-y-3 rounded-2xl border border-line bg-surface p-5 text-sm shadow-sm"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={promo}
                onChange={(e) => {
                  setPromo(e.target.value);
                  setPromoError("");
                }}
                placeholder="Mã giảm giá (nếu có)"
                maxLength={50}
                className="flex-1 rounded-lg border border-line bg-paper px-3 py-2 text-sm outline-none focus:border-forest"
              />
            </div>
            {promoError && <p className="text-xs text-danger">{promoError}</p>}

            <div className="space-y-1.5 border-t border-line pt-3">
              <p className="flex justify-between">
                <span className="text-ink-muted">Tiền hàng</span>
                <span>{formatVnd(quote ? quote.subtotal_amount : fallbackSubtotal)}</span>
              </p>
              {quote && quote.discount_amount > 0 && (
                <p className="flex justify-between text-forest">
                  <span>Giảm giá</span>
                  <span>−{formatVnd(quote.discount_amount)}</span>
                </p>
              )}
              <p className="flex justify-between gap-2">
                <span className="text-ink-muted">Phí giao hàng</span>
                <span className="text-right">
                  {quote
                    ? quote.shipping_fee === quote.shipping_discount
                      ? "Miễn phí"
                      : formatVnd(quote.shipping_fee - quote.shipping_discount)
                    : quoting
                      ? "Đang tính…"
                      : "Chọn Tỉnh/Thành để tính phí"}
                </span>
              </p>
              {quote?.free_shipping_remaining != null && (
                <p className="text-xs text-forest">
                  Mua thêm {formatVnd(quote.free_shipping_remaining)} để được miễn phí giao hàng.
                </p>
              )}
              <p className="flex justify-between border-t border-line pt-2.5 text-base font-semibold text-forest">
                <span>Tổng thanh toán</span>
                <span>{formatVnd(quote ? quote.total_amount : fallbackSubtotal)}</span>
              </p>
            </div>
          </section>

          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-full bg-forest py-3 text-sm font-semibold text-white shadow-sm hover:bg-forest-deep disabled:opacity-60"
          >
            {loading
              ? "Đang đặt hàng…"
              : paymentMethod === "vietqr"
                ? "Đặt hàng & Quét mã QR"
                : "Đặt hàng"}
          </button>

          <p className="text-center text-xs leading-6 text-ink-muted">
            Đặt hàng là bạn đồng ý với{" "}
            <Link href="/chinh-sach/doi-tra" className="text-forest underline">
              Chính sách đổi trả
            </Link>{" "}
            và{" "}
            <Link href="/chinh-sach/bao-mat" className="text-forest underline">
              Chính sách bảo mật
            </Link>
            .
          </p>
        </fieldset>
      </form>
    </div>
  );
}

function ConfirmedOrderItemsList({ items }: { items: NonNullable<CheckoutResponse["items"]> }) {
  const groups = groupOrderItems(items);
  if (!groups.length) return null;
  return (
    <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-paper/70 p-3 text-left text-sm">
      {groups.map(({ item, children }) => (
        <li key={item.id} className="py-2 first:pt-0 last:pb-0">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-medium text-ink">
                {item.product_name_snapshot} × {item.qty}
              </p>
              {item.print_text && (
                <p className="mt-0.5 text-xs text-forest">
                  Nội dung in: <span className="font-semibold text-ink">{item.print_text}</span>
                </p>
              )}
              {children.length > 0 && (
                <ul className="mt-1 space-y-0.5 pl-3 text-xs text-ink-muted">
                  {children.map((child) => (
                    <li key={child.id}>
                      • {child.product_name_snapshot} × {child.qty}
                      {child.print_text ? (
                        <span className="ml-1.5 font-medium text-forest">
                          · Nội dung in: <span className="text-ink">{child.print_text}</span>
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <span className="shrink-0 font-mono text-ink">{formatVnd(item.line_total)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function Field({
  label,
  name,
  value,
  onChange,
  type = "text",
  required,
  optional,
  error,
  maxLength,
}: {
  label: string;
  name?: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  optional?: boolean;
  error?: string;
  maxLength?: number;
}) {
  const errorId = useId();
  const labelText = optional ? `${label} (không bắt buộc)` : label;
  return (
    <label className="block text-sm">
      <span className="font-medium text-ink">{labelText}</span>
      <input
        name={name}
        type={type}
        value={value}
        required={required}
        aria-label={labelText}
        aria-invalid={!!error}
        aria-describedby={error ? errorId : undefined}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1.5 w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm outline-none transition focus:border-forest focus:ring-2 focus:ring-forest/15"
      />
      {error && (
        <span id={errorId} role="alert" className="mt-1 block text-danger">
          {error}
        </span>
      )}
    </label>
  );
}
