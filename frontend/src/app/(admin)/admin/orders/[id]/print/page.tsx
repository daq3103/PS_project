"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, type OrderDetailOut } from "@/lib/api-client";
import { groupOrderItems } from "@/lib/buy-now-print";
import { formatVnd } from "@/lib/format";

function formatShippingAddress(addr?: OrderDetailOut["shipping_address"]): string {
  if (!addr) return "—";
  if (addr.full_address && addr.full_address.trim()) return addr.full_address.trim();
  const parts = [
    addr.street_address ?? addr.street,
    addr.ward_name ?? addr.ward,
    addr.district_name ?? addr.district,
    addr.province_name ?? addr.province,
  ].filter((p): p is string => Boolean(p && p.trim()));
  return parts.length ? parts.join(", ") : "—";
}

export default function AdminOrderPrintPage() {
  const params = useParams<{ id: string }>();
  const orderId = params?.id ?? "";
  const [order, setOrder] = useState<OrderDetailOut | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!orderId) return;
    let alive = true;
    setLoading(true);
    setError("");
    api
      .adminGetOrderDetail(orderId)
      .then((data) => {
        if (alive) setOrder(data);
      })
      .catch((e) => {
        if (alive) setError(e instanceof Error ? e.message : "Không tải được phiếu đơn.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [orderId]);

  const groups = groupOrderItems(order?.items);

  return (
    <div className="mx-auto max-w-2xl">
      <style>{`
        @media print {
          aside, header, footer, nav, [data-no-print] {
            display: none !important;
          }
          main {
            padding: 0 !important;
          }
        }
      `}</style>

      <div data-no-print className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link
          href={`/admin/orders?open=${encodeURIComponent(orderId)}`}
          className="text-sm font-medium text-forest hover:underline"
        >
          ← Quay lại chi tiết đơn
        </Link>
        <button
          type="button"
          disabled={!order}
          onClick={() => window.print()}
          className="rounded-full bg-forest px-5 py-2 text-sm font-semibold text-white hover:bg-forest-deep disabled:opacity-50"
        >
          In phiếu đơn
        </button>
      </div>

      {loading && <p className="text-ink-muted">Đang tải phiếu đơn…</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      {order && !loading && (
        <section className="rounded-xl border border-line bg-white p-6 text-ink shadow-sm print:rounded-none print:border-black print:p-4 print:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4 print:border-black">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Phiếu đóng gói đơn hàng · Pet Home
              </p>
              <h1 className="mt-1 font-mono text-2xl font-bold text-ink">
                Mã đơn: {order.order_code}
              </h1>
              <p className="mt-1 text-xs text-ink-muted">
                Đặt lúc: {new Date(order.created_at).toLocaleString("vi-VN")}
              </p>
            </div>
            <div className="text-right text-sm">
              <p className="font-semibold">
                {order.payment_method === "cod"
                  ? `Thu hộ COD: ${formatVnd(order.total_amount)}`
                  : "Chuyển khoản online"}
              </p>
              {order.tracking_code && (
                <p className="mt-1 font-mono text-xs">MVĐ: {order.tracking_code}</p>
              )}
            </div>
          </div>

          <div className="mt-4 grid gap-3 border-b border-line pb-4 text-sm sm:grid-cols-2 print:border-black">
            <div>
              <p className="text-xs text-ink-muted">Người nhận</p>
              <p className="text-base font-bold">{order.customer_name}</p>
              <p className="mt-0.5 font-mono text-base font-semibold">{order.customer_phone}</p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Địa chỉ nhận hàng</p>
              <p className="font-medium leading-snug">
                {formatShippingAddress(order.shipping_address)}
              </p>
            </div>
            {order.customer_note && (
              <div className="sm:col-span-2">
                <p className="text-xs text-ink-muted">Ghi chú của khách</p>
                <p className="font-medium">{order.customer_note}</p>
              </div>
            )}
          </div>

          <div className="mt-4">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">
              Danh sách sản phẩm đóng gói
            </h2>
            <ul className="mt-3 divide-y divide-line border-y border-line print:divide-black print:border-black">
              {groups.map(({ item, children }) => (
                <li key={item.id} className="py-3.5">
                  <div className="flex items-baseline justify-between gap-4">
                    <div>
                      <p className="text-base font-semibold">
                        {item.product_name_snapshot}
                        {children.length === 0 && item.variant_title_snapshot && item.variant_title_snapshot !== "Mặc định"
                          ? ` — ${item.variant_title_snapshot}`
                          : ""}
                      </p>
                      <p className="font-mono text-xs text-ink-muted">SKU: {item.sku_snapshot}</p>
                    </div>
                    <p className="shrink-0 text-lg font-bold">SL: {item.qty}</p>
                  </div>

                  {item.print_text && (
                    <div className="mt-2 rounded-md border-2 border-ink bg-paper px-3 py-2 print:border-black print:bg-transparent">
                      <p className="text-lg font-bold text-ink">
                        Nội dung in: {item.print_text}
                      </p>
                    </div>
                  )}

                  {children.length > 0 && (
                    <div className="mt-2.5 pl-4 border-l-2 border-line print:border-black">
                      <p className="text-xs font-semibold uppercase text-ink-muted">
                        Thành phần combo:
                      </p>
                      <ul className="mt-1.5 space-y-2">
                        {children.map((child) => (
                          <li key={child.id}>
                            <div className="flex items-baseline justify-between gap-3 text-sm">
                              <div>
                                <span className="font-medium">{child.product_name_snapshot}</span>
                                {child.variant_title_snapshot && child.variant_title_snapshot !== "Mặc định" ? (
                                  <span className="text-ink-muted"> ({child.variant_title_snapshot})</span>
                                ) : null}
                                <span className="ml-2 font-mono text-xs text-ink-muted">
                                  [{child.sku_snapshot}]
                                </span>
                              </div>
                              <span className="shrink-0 font-bold">SL: {child.qty}</span>
                            </div>
                            {child.print_text && (
                              <div className="mt-1.5 rounded-md border-2 border-ink bg-paper px-3 py-2 print:border-black print:bg-transparent">
                                <p className="text-lg font-bold text-ink">
                                  Nội dung in: {child.print_text}
                                </p>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}
