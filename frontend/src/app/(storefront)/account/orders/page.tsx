"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, type OrderOut } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { useVisiblePolling } from "@/lib/use-visible-polling";
import { isOrderFinished, PAYMENT_STATUS_LABEL, notifyPaymentChange } from "@/lib/order-status";
import { CustomerOrderItemsSummary } from "@/components/OrderPrintSummary";

export default function AccountOrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderOut[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function cancel(id: string) {
    setBusy(true); setError(""); setNotice("");
    try { await api.cancelOrder(id, reason.trim() || "Khách yêu cầu hủy"); setCancelling(""); setReason(""); await load(); setNotice("Đã hủy đơn hàng. Thao tác hủy không tự hoàn tiền; nếu đã chuyển khoản, vui lòng liên hệ shop để đối soát và hoàn lại."); }
    catch (e) { setError(e instanceof Error ? e.message : "Chưa hủy được đơn hàng."); }
    finally { setBusy(false); }
  }
  async function pay(id: string) {
    setBusy(true); setError("");
    try {
      sessionStorage.setItem("pethome_latest_order_id", id);
      router.push(`/checkout?order_id=${encodeURIComponent(id)}`);
    } catch (e) { setError(e instanceof Error ? e.message : "Chưa mở được thanh toán."); }
    finally { setBusy(false); }
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const me = await api.me();
      if (!me.user) {
        router.replace("/login");
        return;
      }
      setOrders(await api.listMyOrders({ limit: 50 }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được đơn");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  useVisiblePolling("my-orders", !loading && orders.some(o => !isOrderFinished(o.status)),
    orders.some(o => o.payment_method !== "cod" && o.status === "pending") ? 10000 : 20000,
    async isCurrent => {
      const updated = await api.listMyOrders({limit: 50});
      if (isCurrent()) { for (const next of updated) { const previous = orders.find(o => o.id === next.id); if (previous) notifyPaymentChange(previous, next); } setOrders(updated); }
    });

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="font-display text-3xl">Đơn hàng của tôi</h1>
        <Link href="/account" className="text-sm font-semibold text-forest underline-offset-4 hover:underline">
          ← Tài khoản
        </Link>
      </div>

      {error && <p className="mt-4 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="mt-4 rounded-xl bg-forest/10 p-3 text-sm text-forest">{notice}</p>}
      {loading && <p className="mt-6 text-ink-muted">Đang tải…</p>}
      {!loading && orders.length === 0 && (
        <p className="mt-6 text-ink-muted">
          Chưa có đơn.{" "}
          <Link href="/shop" className="font-semibold text-forest underline">
            Mua sắm ngay
          </Link>
        </p>
      )}

      <ul className="mt-6 space-y-2 text-sm">
        {orders.map((o) => (
          <li key={o.id} className="rounded-xl border border-line bg-paper/80 px-3 py-2 sm:px-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <p className="text-ink-muted">Mã đơn hàng: <strong className="font-mono font-bold text-ink">{o.order_code}</strong></p>
                <span role="status" aria-live="polite" className="font-medium text-forest">{PAYMENT_STATUS_LABEL[o.payment_status] ?? "Đang kiểm tra thanh toán"}</span>
                {o.status === "cancelled" && <span className="font-medium text-danger">Đã hủy</span>}
                <span className="font-semibold text-ink">{formatVnd(o.total_amount)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/track-order?order_code=${encodeURIComponent(o.order_code)}&phone=${encodeURIComponent(o.customer_phone)}`} className="inline-flex min-h-9 items-center rounded-lg border border-forest/20 bg-forest/5 px-3 py-1.5 text-xs font-semibold text-forest transition hover:bg-forest/15">
                  Theo dõi
                </Link>
                <Link href="/account/support" className="inline-flex min-h-9 items-center rounded-lg border border-forest/20 bg-forest/5 px-3 py-1.5 text-xs font-semibold text-forest transition hover:bg-forest/15">Hỗ trợ / đổi trả</Link>
                {o.status === "pending" && o.payment_method !== "cod" && !["paid", "overpaid", "refunded"].includes(o.payment_status) && <button disabled={busy} onClick={() => void pay(o.id)} className="inline-flex min-h-9 items-center rounded-lg bg-forest px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-forest-deep disabled:opacity-50">Tiếp tục thanh toán</button>}
                {["pending", "confirmed", "packed"].includes(o.status) && <button disabled={busy} onClick={() => {setCancelling(o.id); setReason("");}} className="inline-flex min-h-9 items-center rounded-lg border border-danger/25 px-3 py-1.5 text-xs font-semibold text-danger transition hover:bg-danger/5 disabled:opacity-50">Yêu cầu hủy</button>}
              </div>
            </div>
            <CustomerOrderItemsSummary items={o.items} />
            {cancelling === o.id && <div className="mt-3 space-y-3 rounded-xl border border-line p-4"><p>{["paid", "overpaid", "underpaid"].includes(o.payment_status) ? "Shop đã nhận tiền. Hủy đơn sẽ tạo việc cần đối soát và hoàn tiền; tiền chưa tự chuyển lại về tài khoản của bạn. Vui lòng liên hệ shop qua mục Hỗ trợ / đổi trả." : "Hủy đơn sẽ dừng xử lý và giải phóng hàng đã giữ. Nếu bạn đã chuyển khoản nhưng trạng thái chưa cập nhật, vui lòng liên hệ shop để đối soát; thao tác hủy không tự hoàn tiền."}</p><label className="block">Lý do hủy<input value={reason} maxLength={1000} onChange={e => setReason(e.target.value)} className="mt-1 block w-full rounded-lg border border-line p-2" /></label><div className="flex gap-4"><button disabled={busy} onClick={() => void cancel(o.id)} className="rounded-lg bg-danger px-4 py-2 font-semibold text-white disabled:opacity-50">Xác nhận hủy đơn</button><button onClick={() => setCancelling("")} className="rounded-lg border border-line px-4 py-2 font-semibold text-forest">Giữ đơn hàng</button></div></div>}
          </li>
        ))}
      </ul>
    </div>
  );
}
