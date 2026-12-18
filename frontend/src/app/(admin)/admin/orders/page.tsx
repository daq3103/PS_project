"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  api,
  type OrderDetailOut,
  type OrderOut,
} from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { notify } from "@/lib/notifications";
import { useVisiblePolling } from "@/lib/use-visible-polling";
import { PAYMENT_STATUS_LABEL, notifyPaymentChange } from "@/lib/order-status";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Drawer } from "@/components/admin/Drawer";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { FilterBar, FilterField } from "@/components/admin/FilterBar";
import { useConfirm } from "@/components/admin/ConfirmDialog";
import { DeleteRecordButton } from "@/components/admin/DeleteRecordButton";
import { AdminOrderPrintSection } from "@/components/OrderPrintSummary";

const STATUS_LABELS: Record<string, string> = {
  pending: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  packed: "Đã xác nhận",
  shipped: "Đã giao vận chuyển",
  delivered: "Hoàn thành",
  cancelled: "Đã hủy",
  returned: "Hoàn hàng",
};

const WORKFLOW_STEPS = [
  { key: "confirmed", label: "Xác nhận đơn hàng" },
  { key: "shipped", label: "Đã giao cho vận chuyển" },
  { key: "delivered", label: "Hoàn thành" },
] as const;

type CarrierCode = "ghn" | "ghtk" | "viettel_post" | "other";

type PipelineTab =
  | "active"
  | "pending"
  | "ready_to_ship"
  | "shipped"
  | "closed"
  | "cancelled"
  | "all";

type StageCounts = {
  active: number;
  pending: number;
  ready_to_ship: number;
  shipped: number;
  capped: boolean;
};

const EMPTY_COUNTS: StageCounts = {
  active: 0,
  pending: 0,
  ready_to_ship: 0,
  shipped: 0,
  capped: false,
};

function isOnlineUnpaid(order: Pick<OrderOut, "payment_method" | "payment_status">) {
  return order.payment_method !== "cod" && !["paid", "overpaid"].includes(order.payment_status);
}

function countActiveStages(rows: OrderOut[]): StageCounts {
  const counts: StageCounts = {
    active: rows.length,
    pending: 0,
    ready_to_ship: 0,
    shipped: 0,
    capped: rows.length >= 200,
  };
  for (const row of rows) {
    if (row.status === "pending") counts.pending += 1;
    else if (row.status === "confirmed" || row.status === "packed") counts.ready_to_ship += 1;
    else if (row.status === "shipped") counts.shipped += 1;
  }
  return counts;
}

function resolveInitialTab(
  viewParam: string | null,
  statusParam: string | null,
  reportMetric: string | null,
  tabParam: string | null,
): PipelineTab {
  if (reportMetric) return "all";
  if (tabParam === "ready_to_ship") return "ready_to_ship";
  if (statusParam === "pending") return "pending";
  if (statusParam === "confirmed" || statusParam === "packed") return "ready_to_ship";
  if (statusParam === "shipped") return "shipped";
  if (statusParam === "delivered") return "closed";
  if (statusParam === "cancelled") return "cancelled";
  if (viewParam === "closed") return "closed";
  if (viewParam === "all") return "all";
  return "active";
}

function queryForTab(tab: PipelineTab): { view: "active" | "closed" | "all"; status: string } {
  switch (tab) {
    case "active":
      return { view: "active", status: "" };
    case "pending":
      return { view: "active", status: "pending" };
    case "ready_to_ship":
      return { view: "active", status: "confirmed" };
    case "shipped":
      return { view: "active", status: "shipped" };
    case "closed":
      return { view: "closed", status: "" };
    case "cancelled":
      return { view: "all", status: "cancelled" };
    case "all":
      return { view: "all", status: "" };
  }
}

function ReservationWarning({ order }: { order: OrderOut }) {
  if (order.status !== "pending" || order.payment_method !== "cod" || !order.reservation_expires_at) return null;
  const remaining = new Date(order.reservation_expires_at).getTime() - Date.now();
  if (remaining > 4 * 60 * 60 * 1000 || !Number.isFinite(remaining)) return null;
  const minutes = Math.ceil(remaining / 60000);
  const hours = Math.floor(minutes / 60);
  const duration = hours > 0 ? `${hours} giờ ${minutes % 60} phút` : `${minutes} phút`;
  return (
    <p className="mt-1 rounded bg-honey/15 px-2 py-0.5 text-xs font-semibold text-ink">
      {remaining <= 0 ? "Đã hết hạn xác nhận" : `Còn ${duration} để xác nhận`}
    </p>
  );
}

function visibleStatusHistory(history: OrderDetailOut["status_history"]) {
  return history.filter(
    (h) =>
      !(
        h.actor_type === "webhook"
        && h.from_status === "pending"
        && h.to_status === "confirmed"
      ),
  );
}

function OrderProgressStepper({ order }: { order: OrderDetailOut }) {
  if (order.status === "cancelled" || order.status === "returned") {
    return (
      <div className="flex items-center justify-between rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm">
        <span className="font-semibold text-danger">
          {STATUS_LABELS[order.status] ?? order.status}
        </span>
        <StatusBadge status={order.payment_status} label={PAYMENT_STATUS_LABEL[order.payment_status]} />
      </div>
    );
  }

  // Step index representing the NEXT action (0: confirm, 1: ship, 2: complete, 3: all done)
  const completedSteps =
    order.status === "pending"
      ? 0
      : order.status === "confirmed" || order.status === "packed"
        ? 1
        : order.status === "shipped"
          ? 2
          : 3;

  return (
    <div className="rounded-xl border border-line bg-surface p-4">
      <ol className="grid grid-cols-3 gap-2" aria-label="Tiến trình 3 bước xử lý đơn hàng">
        {WORKFLOW_STEPS.map((step, index) => {
          const done = completedSteps > index;
          const current = completedSteps === index;
          return (
            <li key={step.key} className="flex flex-col items-center text-center">
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                  done
                    ? "bg-forest text-white"
                    : current
                      ? "border-2 border-forest bg-forest/10 text-forest"
                      : "border border-line bg-paper text-ink-muted"
                }`}
              >
                {done ? "✓" : index + 1}
              </span>
              <span
                className={`mt-1.5 text-xs leading-tight ${
                  current ? "font-semibold text-forest" : done ? "text-ink" : "text-ink-muted"
                }`}
              >
                {step.label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function OrderDetailDrawer({
  orderId,
  open,
  onClose,
  onMutated,
}: {
  orderId: string | null;
  open: boolean;
  onClose: () => void;
  onMutated: () => void;
}) {
  const [order, setOrder] = useState<OrderDetailOut | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirm();

  const [carrier, setCarrier] = useState<CarrierCode>("ghn");
  const [tracking, setTracking] = useState("");

  useEffect(() => {
    setCarrier("ghn");
    setTracking("");
    setError("");
  }, [orderId]);

  const load = useCallback(async () => {
    if (!orderId) return;
    setLoading(true);
    setError("");
    try {
      const detail = await api.adminGetOrderDetail(orderId);
      setOrder(detail);
      if (detail.fulfillment?.tracking_code) {
        setTracking(detail.fulfillment.tracking_code);
      }
      if (
        detail.fulfillment?.carrier_code &&
        ["ghn", "ghtk", "viettel_post", "other"].includes(detail.fulfillment.carrier_code)
      ) {
        setCarrier(detail.fulfillment.carrier_code as CarrierCode);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được đơn");
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  useVisiblePolling(orderId ?? "", open && !!orderId && !loading, 10000, async (isCurrent) => {
    if (!orderId) return;
    const updated = await api.adminGetOrderDetail(orderId);
    if (isCurrent()) {
      if (order) notifyPaymentChange(order, updated);
      setOrder(updated);
    }
  });

  async function handleConfirmOrder() {
    if (!order) return;
    const manualTransfer = isOnlineUnpaid(order);
    const ok = await confirm({
      title: "Bước 1: Xác nhận đơn hàng",
      message: manualTransfer
        ? `Đơn chuyển khoản ${order.order_code} (${formatVnd(order.total_amount)}) chưa có thông báo tự động từ cổng thanh toán. Xác nhận shop đã nhận đủ tiền và duyệt đơn?`
        : `Xác nhận đơn hàng ${order.order_code}?`,
      confirmText: "Xác nhận đơn",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await api.adminConfirmOrder(order.id);
      await load();
      onMutated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xác nhận đơn thất bại");
    } finally {
      setBusy(false);
    }
  }

  async function handleShipOrder() {
    if (!order) return;
    const cleanedTracking = tracking.trim();
    if (cleanedTracking && !/^[A-Za-z0-9_-]{3,100}$/.test(cleanedTracking)) {
      const msg = "Mã vận đơn chỉ gồm chữ, số, dấu gạch ngang (tối thiểu 3 ký tự).";
      setError(msg);
      notify(msg, "error");
      return;
    }
    const ok = await confirm({
      title: "Bước 2: Đã giao cho vận chuyển",
      message: cleanedTracking
        ? `Xác nhận đã bàn giao đơn ${order.order_code} cho đơn vị vận chuyển (mã vận đơn: ${cleanedTracking}) và trừ kho?`
        : `Xác nhận đã giao đơn ${order.order_code} cho vận chuyển và trừ kho?`,
      confirmText: "Đã giao cho vận chuyển",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await api.adminShipOrder(
        order.id,
        cleanedTracking
          ? { carrier_code: carrier, tracking_code: cleanedTracking }
          : undefined,
      );
      await load();
      onMutated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cập nhật giao vận chuyển thất bại");
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteOrder() {
    if (!order) return;
    const codAutoPay = order.payment_method === "cod" && order.payment_status !== "paid";
    const ok = await confirm({
      title: "Bước 3: Hoàn thành đơn hàng",
      message: codAutoPay
        ? `Hoàn thành đơn ${order.order_code} và ghi nhận đã thu ${formatVnd(order.total_amount)} COD?`
        : `Hoàn thành đơn hàng ${order.order_code}?`,
      confirmText: "Hoàn thành",
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await api.confirmManualDelivery(order.id);
      await load();
      onMutated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Hoàn thành đơn thất bại");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelOrder() {
    if (!order) return;
    const ok = await confirm({
      title: "Hủy đơn hàng",
      message: `Bạn có chắc muốn hủy đơn ${order.order_code}?`,
      variant: "danger",
      confirmText: "Hủy đơn",
    });
    if (!ok) return;
    const reason = window.prompt("Lý do hủy (tuỳ chọn):") ?? undefined;
    setBusy(true);
    setError("");
    try {
      await api.cancelOrder(order.id, reason);
      await load();
      onMutated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Hủy đơn thất bại");
    } finally {
      setBusy(false);
    }
  }

  const canCancel = order != null && !["shipped", "delivered", "cancelled", "returned"].includes(order.status);

  return (
    <Drawer open={open} onClose={onClose} title={`Đơn ${order?.order_code ?? orderId ?? ""}`}>
      {dialog}
      {loading && <p className="text-ink-muted">Đang tải…</p>}
      {error && (
        <p role="alert" className="mb-4 rounded-lg border border-danger/30 bg-danger/5 p-3 text-sm text-danger">
          {error}
        </p>
      )}
      {order && !loading && (
        <div className="space-y-5">
          {/* 1. Tiến trình 3 bước */}
          <OrderProgressStepper order={order} />

          {/* 2. Thao tác bước tiếp theo */}
          <div className="space-y-3 rounded-xl border border-forest/25 bg-forest/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-forest">Thao tác đơn hàng</h3>
              {canCancel && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCancelOrder()}
                  className="text-xs font-medium text-danger hover:underline disabled:opacity-50"
                >
                  Hủy đơn
                </button>
              )}
            </div>

            {order.status === "pending" && (
              <div className="space-y-2.5">
                <p className="text-xs text-ink-muted">
                  {isOnlineUnpaid(order)
                    ? "Đơn chuyển khoản QR sẽ tự xác nhận khi khách quét mã thành công. Nếu khách đã chuyển khoản riêng, bạn có thể bấm xác nhận thủ công bên dưới."
                    : "Kiểm tra thông tin nhận hàng rồi bấm xác nhận đơn."}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmOrder()}
                  className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
                >
                  {busy
                    ? "Đang xử lý…"
                    : isOnlineUnpaid(order)
                      ? "Xác nhận đã nhận tiền & duyệt đơn"
                      : "1. Xác nhận đơn hàng"}
                </button>
              </div>
            )}

            {(order.status === "confirmed" || order.status === "packed") && (
              <div className="space-y-3">
                <p className="text-xs text-ink-muted">
                  Nhập mã vận đơn nếu gửi qua hãng (hoặc để trống nếu tự giao), sau đó bấm 1 nút để trừ kho và chuyển sang đang giao.
                </p>
                <div className="grid gap-2.5 sm:grid-cols-[150px_minmax(0,1fr)]">
                  <select
                    aria-label="Đơn vị vận chuyển"
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value as CarrierCode)}
                    className="rounded-lg border border-line bg-surface px-2.5 py-2 text-sm"
                  >
                    <option value="ghn">GHN</option>
                    <option value="ghtk">GHTK</option>
                    <option value="viettel_post">Viettel Post</option>
                    <option value="other">Đơn vị khác</option>
                  </select>
                  <input
                    value={tracking}
                    maxLength={100}
                    placeholder="Mã vận đơn (không bắt buộc)"
                    onChange={(e) => setTracking(e.target.value)}
                    className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleShipOrder()}
                  className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
                >
                  {busy ? "Đang xử lý…" : "2. Đã giao cho vận chuyển"}
                </button>
              </div>
            )}

            {order.status === "shipped" && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-ink-muted">
                  {order.payment_method === "cod"
                    ? `Bấm Hoàn thành khi đơn đã giao xong (hệ thống tự ghi nhận đã thu ${formatVnd(order.total_amount)} COD).`
                    : "Bấm Hoàn thành khi khách đã nhận hàng."}
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCompleteOrder()}
                  className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
                >
                  {busy ? "Đang xử lý…" : "3. Hoàn thành"}
                </button>
              </div>
            )}

            {(order.status === "delivered" || order.status === "cancelled" || order.status === "returned") && (
              <p className="text-sm text-ink-muted">
                {order.status === "cancelled"
                  ? "Đơn hàng đã hủy."
                  : "Đơn hàng đã hoàn thành."}
              </p>
            )}
          </div>

          {/* 3. Thông tin khách & thanh toán */}
          <div className="grid gap-4 rounded-xl border border-line bg-surface p-4 sm:grid-cols-2">
            <div>
              <p className="text-xs text-ink-muted">Khách hàng</p>
              <p className="font-medium">{order.customer_name}</p>
              <p className="text-sm text-ink-muted">{order.customer_phone}</p>
              {order.customer_email && <p className="text-sm text-ink-muted">{order.customer_email}</p>}
            </div>
            <div>
              <p className="text-xs text-ink-muted">Địa chỉ giao</p>
              <p className="text-sm">
                {order.shipping_address
                  ? order.shipping_address.full_address
                    ?? `${order.shipping_address.street_address ?? order.shipping_address.street ?? ""}, ${order.shipping_address.ward_name ?? order.shipping_address.ward ?? ""}, ${order.shipping_address.district_name ?? order.shipping_address.district ?? ""}, ${order.shipping_address.province_name ?? order.shipping_address.province ?? ""}`
                  : "—"}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Thanh toán</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <StatusBadge status={order.payment_status} label={PAYMENT_STATUS_LABEL[order.payment_status]} />
                <span className="text-xs uppercase text-ink-muted">
                  {order.payment_method === "vietqr" ? "QR / Chuyển khoản" : "COD"}
                </span>
              </div>
            </div>
            <div>
              <p className="text-xs text-ink-muted">Tổng đơn · Đặt lúc</p>
              <p className="font-display text-xl text-forest">{formatVnd(order.total_amount)}</p>
              {order.subtotal_amount != null && (
                <p className="text-xs text-ink-muted">
                  Tạm tính {formatVnd(order.subtotal_amount)}
                  {order.discount_amount ? ` · Giảm ${formatVnd(order.discount_amount)}` : ""}
                  {order.shipping_fee != null ? ` · Ship ${formatVnd(order.shipping_fee)}` : ""}
                </p>
              )}
              <p className="mt-0.5 text-xs text-ink-muted">
                {new Date(order.created_at).toLocaleString("vi-VN")}
              </p>
            </div>
          </div>

          {order.fulfillment?.tracking_code && (
            <div className="rounded-xl border border-line bg-surface p-4 text-sm">
              <span className="text-ink-muted">Vận đơn:</span>{" "}
              <span className="font-medium uppercase">{order.fulfillment.carrier_code}</span>{" "}
              · <span className="font-mono">{order.fulfillment.tracking_code}</span>
            </div>
          )}

          {/* 4. Sản phẩm & phiếu in */}
          <div>
            <h4 className="font-medium">Sản phẩm ({order.items.length})</h4>
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line bg-surface text-sm">
              {order.items.map((item) => (
                <li key={item.id} className="flex items-start justify-between px-4 py-3">
                  <div>
                    <p className="font-medium">{item.product_name_snapshot}</p>
                    <p className="text-xs text-ink-muted">
                      {item.variant_title_snapshot} · {item.sku_snapshot} · SL {item.qty}
                    </p>
                  </div>
                  <p className="font-mono">{formatVnd(item.line_total)}</p>
                </li>
              ))}
            </ul>
          </div>
          <AdminOrderPrintSection orderId={order.id} items={order.items} />

          {/* 5. Lịch sử trạng thái */}
          <details className="rounded-xl border border-line bg-surface px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium text-ink-muted hover:text-forest">
              Lịch sử trạng thái ({visibleStatusHistory(order.status_history).length})
            </summary>
            <ul className="mt-3 space-y-2 border-t border-line pt-3">
              {visibleStatusHistory(order.status_history).map((h) => (
                <li key={h.id} className="flex flex-wrap gap-2 text-xs">
                  <span className="text-ink-muted">
                    {new Date(h.created_at).toLocaleString("vi-VN")}
                  </span>
                  <span>
                    {h.from_status ? `${STATUS_LABELS[h.from_status] ?? h.from_status} → ` : ""}
                    <span className="font-medium">{STATUS_LABELS[h.to_status] ?? h.to_status}</span>
                  </span>
                  {h.note && <span className="text-ink-muted">· {h.note}</span>}
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </Drawer>
  );
}

export default function AdminOrdersPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [orders, setOrders] = useState<OrderOut[]>([]);
  const [counts, setCounts] = useState<StageCounts>(EMPTY_COUNTS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [tab, setTab] = useState<PipelineTab>(() =>
    resolveInitialTab(
      searchParams.get("view"),
      searchParams.get("status"),
      searchParams.get("report_metric"),
      searchParams.get("tab"),
    ),
  );
  const [reportMetric, setReportMetric] = useState(searchParams.get("report_metric") ?? "");
  const [customStatus, setCustomStatus] = useState(() => {
    const s = searchParams.get("status") ?? "";
    const rm = searchParams.get("report_metric") ?? "";
    return rm ? s : "";
  });
  const [payment, setPayment] = useState(searchParams.get("payment_method") ?? "");
  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const [dateFrom, setDateFrom] = useState(searchParams.get("date_from") ?? "");
  const [dateTo, setDateTo] = useState(searchParams.get("date_to") ?? "");
  const [offset, setOffset] = useState(0);
  const [openOrderId, setOpenOrderId] = useState<string | null>(searchParams.get("open"));

  const { confirm, dialog } = useConfirm();

  const activeQuery = useMemo(() => {
    if (reportMetric) {
      return { view: "all" as const, status: customStatus };
    }
    return queryForTab(tab);
  }, [tab, reportMetric, customStatus]);

  const fetchOrdersSnapshot = useCallback(async () => {
    const [list, activeSummary] = await Promise.all([
      api.adminListOrders({
        view: activeQuery.view,
        status: activeQuery.status || undefined,
        payment_method: payment || undefined,
        q: q || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        report_metric: reportMetric || undefined,
        limit: 50,
        offset,
      }),
      api.adminListOrders({ view: "active", limit: 200 }).catch(() => null),
    ]);
    return { list, activeSummary };
  }, [activeQuery, payment, q, dateFrom, dateTo, reportMetric, offset]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { list, activeSummary } = await fetchOrdersSnapshot();
      setOrders(list);
      if (activeSummary) setCounts(countActiveStages(activeSummary));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được danh sách đơn");
    } finally {
      setLoading(false);
    }
  }, [fetchOrdersSnapshot]);

  useEffect(() => {
    void load();
  }, [load]);

  useVisiblePolling(
    JSON.stringify([activeQuery, tab, payment, q, dateFrom, dateTo, reportMetric, offset]),
    !loading,
    10000,
    async (isCurrent) => {
      const { list: updated, activeSummary } = await fetchOrdersSnapshot();
      if (isCurrent()) {
        for (const next of updated) {
          const previous = orders.find((o) => o.id === next.id);
          if (previous) notifyPaymentChange(previous, next);
        }
        setOrders(updated);
        if (activeSummary) setCounts(countActiveStages(activeSummary));
      }
    },
  );

  function updateSearch(params: Record<string, string>) {
    const sp = new URLSearchParams(searchParams.toString());
    Object.entries(params).forEach(([k, v]) => {
      if (v) sp.set(k, v);
      else sp.delete(k);
    });
    const qs = sp.toString();
    router.replace(qs ? `/admin/orders?${qs}` : "/admin/orders", { scroll: false });
  }

  function selectTab(next: PipelineTab) {
    setTab(next);
    setReportMetric("");
    setCustomStatus("");
    setOffset(0);
    const qNext = queryForTab(next);
    updateSearch({
      view: qNext.view === "active" && !qNext.status ? "" : qNext.view,
      status: qNext.status,
      tab: next === "ready_to_ship" ? "ready_to_ship" : "",
      report_metric: "",
    });
  }

  function openDrawer(id: string) {
    setOpenOrderId(id);
    updateSearch({ open: id });
  }

  async function quickConfirm(o: OrderOut) {
    const manualTransfer = isOnlineUnpaid(o);
    const ok = await confirm({
      title: "1. Xác nhận đơn hàng",
      message: manualTransfer
        ? `Đơn chuyển khoản ${o.order_code} (${formatVnd(o.total_amount)}) chưa có thông báo tự động. Xác nhận shop đã nhận đủ tiền và duyệt đơn?`
        : `Xác nhận đơn hàng ${o.order_code}?`,
      confirmText: "Xác nhận",
    });
    if (!ok) return;
    try {
      await api.adminConfirmOrder(o.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Xác nhận đơn thất bại");
    }
  }

  async function quickShip(o: OrderOut) {
    const ok = await confirm({
      title: "2. Đã giao cho vận chuyển",
      message: `Xác nhận đã giao đơn ${o.order_code} cho vận chuyển và trừ kho? (Mở chi tiết đơn nếu bạn muốn điền mã vận đơn trước.)`,
      confirmText: "Đã giao vận chuyển",
    });
    if (!ok) return;
    try {
      await api.adminShipOrder(o.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cập nhật giao vận chuyển thất bại");
    }
  }

  async function quickComplete(o: OrderOut) {
    const codAutoPay = o.payment_method === "cod" && o.payment_status !== "paid";
    const ok = await confirm({
      title: "3. Hoàn thành đơn hàng",
      message: codAutoPay
        ? `Hoàn thành đơn ${o.order_code} và ghi nhận đã thu ${formatVnd(o.total_amount)} COD?`
        : `Hoàn thành đơn hàng ${o.order_code}?`,
      confirmText: "Hoàn thành",
    });
    if (!ok) return;
    try {
      await api.confirmManualDelivery(o.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Hoàn thành đơn thất bại");
    }
  }

  const pipelineTabs: { id: PipelineTab; label: string; count?: number; highlight?: boolean }[] = [
    { id: "active", label: "Cần xử lý", count: counts.active },
    { id: "pending", label: "1. Chờ xác nhận", count: counts.pending, highlight: counts.pending > 0 },
    { id: "ready_to_ship", label: "2. Chờ giao vận chuyển", count: counts.ready_to_ship },
    { id: "shipped", label: "3. Đang giao", count: counts.shipped },
    { id: "closed", label: "Hoàn thành" },
    { id: "cancelled", label: "Đã hủy" },
    { id: "all", label: "Tất cả" },
  ];

  const columns: Column<OrderOut>[] = [
    {
      key: "delete",
      header: "",
      cell: (o) => (
        <div onClick={(e) => e.stopPropagation()}>
          <DeleteRecordButton kind="orders" id={o.id} onDeleted={load} />
        </div>
      ),
    },
    {
      key: "code",
      header: "Mã đơn",
      cell: (o) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openDrawer(o.id);
          }}
          className="font-mono font-medium text-forest hover:underline"
        >
          {o.order_code}
        </button>
      ),
    },
    {
      key: "customer",
      header: "Khách",
      cell: (o) => (
        <div>
          <p className="font-medium">{o.customer_name}</p>
          <p className="text-xs text-ink-muted">{o.customer_phone}</p>
        </div>
      ),
    },
    {
      key: "total",
      header: "Tổng",
      align: "right",
      width: "w-28",
      cell: (o) => <span className="tabular-nums font-medium">{formatVnd(o.total_amount)}</span>,
    },
    {
      key: "status",
      header: "Trạng thái",
      width: "w-40",
      cell: (o) => (
        <div>
          <StatusBadge status={o.status} label={STATUS_LABELS[o.status]} />
          <ReservationWarning order={o} />
        </div>
      ),
    },
    {
      key: "payment",
      header: "Thanh toán",
      width: "w-40",
      cell: (o) => (
        <div className="space-y-1">
          <StatusBadge status={o.payment_status} label={PAYMENT_STATUS_LABEL[o.payment_status]} />
          <p className="text-xs uppercase text-ink-muted">
            {o.payment_method === "vietqr" ? "QR / CK" : "COD"}
          </p>
        </div>
      ),
    },
    {
      key: "created",
      header: "Thời gian",
      width: "w-40",
      cell: (o) => new Date(o.created_at).toLocaleString("vi-VN"),
    },
    {
      key: "actions",
      header: "Thao tác nhanh",
      width: "w-48",
      cell: (o) => (
        <div className="flex flex-wrap gap-1.5" onClick={(e) => e.stopPropagation()}>
          {o.status === "pending" && (
            <MiniBtn
              label="Xác nhận đơn"
              primary
              onClick={() => void quickConfirm(o)}
            />
          )}
          {(o.status === "confirmed" || o.status === "packed") && (
            <MiniBtn
              label="Đã giao vận chuyển"
              primary
              onClick={() => void quickShip(o)}
            />
          )}
          {o.status === "shipped" && (
            <MiniBtn
              label="Hoàn thành"
              primary
              onClick={() => void quickComplete(o)}
            />
          )}
        </div>
      ),
    },
  ];

  const hasFilters = Boolean(payment || q || dateFrom || dateTo || reportMetric || tab !== "active");

  return (
    <div>
      {dialog}
      <OrderDetailDrawer
        orderId={openOrderId}
        open={!!openOrderId}
        onClose={() => {
          setOpenOrderId(null);
          updateSearch({ open: "" });
        }}
        onMutated={load}
      />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-forest">Xử lý đơn hàng</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Quy trình 3 bước gọn nhẹ: 1. Xác nhận đơn hàng → 2. Đã giao cho vận chuyển → 3. Hoàn thành.
          </p>
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setTab("active");
              setPayment("");
              setQ("");
              setDateFrom("");
              setDateTo("");
              setReportMetric("");
              setCustomStatus("");
              setOffset(0);
              router.replace("/admin/orders", { scroll: false });
            }}
            className="rounded-full border border-line px-4 py-1.5 text-sm text-ink-muted hover:border-forest hover:text-forest"
          >
            Về mặc định
          </button>
        )}
      </div>

      <div
        className="mt-5 flex gap-1.5 overflow-x-auto border-b border-line pb-2"
        role="tablist"
        aria-label="Luồng xử lý đơn hàng"
      >
        {pipelineTabs.map((item) => {
          const selected = !reportMetric && tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => selectTab(item.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition ${
                selected
                  ? "bg-forest text-white"
                  : "border border-line bg-surface text-ink-muted hover:border-forest/40 hover:text-forest"
              }`}
            >
              <span>{item.label}</span>
              {item.count != null && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
                    selected
                      ? "bg-white/20 text-white"
                      : item.highlight
                        ? "bg-honey/25 text-ink"
                        : "bg-ink/5 text-ink-muted"
                  }`}
                >
                  {item.count}
                  {counts.capped && item.id === "active" ? "+" : ""}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        <FilterBar>
          <FilterField label="Tìm kiếm">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onBlur={() => updateSearch({ q })}
              onKeyDown={(e) => e.key === "Enter" && updateSearch({ q })}
              placeholder="Mã đơn / SĐT / Tên"
              className="w-52 rounded-sm border border-line bg-paper px-2.5 py-1.5"
            />
          </FilterField>
          <FilterField label="Thanh toán">
            <select
              value={payment}
              onChange={(e) => {
                setPayment(e.target.value);
                setOffset(0);
                updateSearch({ payment_method: e.target.value });
              }}
              className="rounded-sm border border-line bg-paper px-2 py-1.5"
            >
              <option value="">Tất cả</option>
              <option value="cod">COD</option>
              <option value="vietqr">QR / Chuyển khoản</option>
            </select>
          </FilterField>
          <FilterField label="Từ ngày">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setOffset(0);
                updateSearch({ date_from: e.target.value });
              }}
              className="rounded-sm border border-line bg-paper px-2 py-1.5"
            />
          </FilterField>
          <FilterField label="Đến ngày">
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setOffset(0);
                updateSearch({ date_to: e.target.value });
              }}
              className="rounded-sm border border-line bg-paper px-2 py-1.5"
            />
          </FilterField>
        </FilterBar>
      </div>

      {error && <p className="mt-4 text-sm text-danger">{error}</p>}

      <div className="mt-4">
        {reportMetric && (
          <p className="mb-3 rounded-lg bg-forest/8 px-3 py-2 text-sm text-forest">
            Đang lọc từ báo cáo bán hàng:{" "}
            <strong>
              {({
                all: "Tổng số đơn",
                cancelled: "Đơn đã hủy",
                ordered: "Đơn không hủy",
                delivered: "Đơn đã hoàn thành",
                paid: "Đơn đã thanh toán",
                discount: "Đơn có giảm giá",
              } as Record<string, string>)[reportMetric] ?? reportMetric}
            </strong>
          </p>
        )}
        <DataTable
          columns={columns}
          rows={orders}
          keyExtractor={(o) => o.id}
          onRowClick={(o) => openDrawer(o.id)}
          rowAriaLabel={(o) => `Mở chi tiết đơn ${o.order_code}`}
          loading={loading}
          empty="Không có đơn hàng ở bước này."
        />
        <div className="mt-4 flex items-center gap-3 text-sm">
          <button
            type="button"
            disabled={offset === 0 || loading}
            onClick={() => setOffset((value) => Math.max(0, value - 50))}
            className="rounded-full border border-line px-4 py-2 disabled:opacity-40"
          >
            Trang trước
          </button>
          <span>Trang {Math.floor(offset / 50) + 1}</span>
          <button
            type="button"
            disabled={orders.length < 50 || loading}
            onClick={() => setOffset((value) => value + 50)}
            className="rounded-full border border-line px-4 py-2 disabled:opacity-40"
          >
            Trang sau
          </button>
        </div>
      </div>
    </div>
  );
}

function MiniBtn({
  label,
  onClick,
  primary,
}: {
  label: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
        primary
          ? "bg-forest text-white hover:bg-forest-deep"
          : "border border-forest text-forest hover:bg-forest/8"
      }`}
    >
      {label}
    </button>
  );
}
