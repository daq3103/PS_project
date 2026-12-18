"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api, type DashboardOut, type OrderOut, type SalesReport } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { KpiCard } from "@/components/admin/KpiCard";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { useAdminUser } from "@/components/admin/AdminUserContext";

const recentColumns: Column<OrderOut>[] = [
  { key: "code", header: "Mã đơn", cell: (o) => <span className="font-mono">{o.order_code}</span> },
  {
    key: "customer",
    header: "Khách",
    cell: (o) => (
      <div>
        <p>{o.customer_name}</p>
        <p className="text-xs text-ink-muted">{o.customer_phone}</p>
      </div>
    ),
  },
  { key: "total", header: "Tổng", align: "right", cell: (o) => formatVnd(o.total_amount) },
  { key: "status", header: "Trạng thái", cell: (o) => <StatusBadge status={o.status} /> },
  { key: "payment", header: "Thanh toán", cell: (o) => <StatusBadge status={o.payment_status} /> },
  {
    key: "created",
    header: "Thời gian",
    cell: (o) => new Date(o.created_at).toLocaleString("vi-VN"),
  },
  {
    key: "action",
    header: "",
    cell: (o) => (
      <Link href={`/admin/orders?open=${o.id}`} className="text-forest hover:underline">
        Mở
      </Link>
    ),
  },
];

const DAILY_STATUS_LABELS: Record<string, string> = {
  pending: "Chờ",
  confirmed: "Đã xác nhận",
  packed: "Đã đóng gói",
  shipped: "Đang giao",
  delivered: "Đã giao",
  cancelled: "Đã hủy",
  returned: "Đã hoàn",
};

export default function AdminShopReportPage() {
  const user = useAdminUser();
  const router = useRouter();
  const searchParams = useSearchParams();
  const canViewSales =
    user == null
    || user.role === "owner"
    || user.staff_permissions?.includes("warehouse") === true;

  const [tab, setTab] = useState<"overview" | "sales">(() =>
    searchParams.get("tab") === "sales" ? "sales" : "overview",
  );
  const [data, setData] = useState<DashboardOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sales, setSales] = useState<SalesReport | null>(null);
  const [salesLoading, setSalesLoading] = useState(false);
  const [salesError, setSalesError] = useState("");

  const effectiveTab = canViewSales ? tab : "overview";

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api.adminDashboard());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được tổng quan Shop");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSales = useCallback(async () => {
    if (!canViewSales) return;
    setSalesLoading(true);
    setSalesError("");
    try {
      setSales(await api.salesReport(dateFrom, dateTo));
    } catch (e) {
      setSales(null);
      setSalesError(e instanceof Error ? e.message : "Chưa tải được số liệu bán hàng.");
    } finally {
      setSalesLoading(false);
    }
  }, [canViewSales, dateFrom, dateTo]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (effectiveTab === "sales") void loadSales();
  }, [effectiveTab, loadSales]);

  function selectTab(next: "overview" | "sales") {
    setTab(next);
    router.replace(next === "sales" ? "/admin/shop?tab=sales" : "/admin/shop", { scroll: false });
  }

  const reportHref = (metric: string, day?: string, status?: string) => {
    const query = new URLSearchParams({
      date_from: day ?? sales?.date_from ?? "",
      date_to: day ?? sales?.date_to ?? "",
      report_metric: metric,
    });
    if (status) query.set("status", status);
    return `/admin/orders?${query.toString()}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-forest">Doanh thu &amp; Báo cáo</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Theo dõi nhanh tình hình hôm nay và báo cáo bán hàng theo khoảng ngày.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void (effectiveTab === "sales" ? loadSales() : loadOverview())}
          disabled={loading || salesLoading}
          className="rounded-full border border-forest px-4 py-1.5 text-sm text-forest hover:bg-forest/8 disabled:opacity-50"
        >
          {loading || salesLoading ? "Đang tải…" : "Làm mới"}
        </button>
      </div>

      {canViewSales && (
        <div className="flex flex-wrap gap-2 border-b border-line pb-2" role="tablist" aria-label="Chế độ xem báo cáo">
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === "overview"}
            onClick={() => selectTab("overview")}
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${
              effectiveTab === "overview"
                ? "bg-forest text-white"
                : "border border-line bg-surface text-ink-muted hover:border-forest/40 hover:text-forest"
            }`}
          >
            Tổng quan hôm nay
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={effectiveTab === "sales"}
            onClick={() => selectTab("sales")}
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${
              effectiveTab === "sales"
                ? "bg-forest text-white"
                : "border border-line bg-surface text-ink-muted hover:border-forest/40 hover:text-forest"
            }`}
          >
            Báo cáo theo khoảng ngày
          </button>
        </div>
      )}

      {effectiveTab === "overview" ? (
        <div>
          {error && <p className="text-sm text-danger">{error}</p>}
          {!data && loading && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-24 animate-pulse rounded-sm border border-line bg-surface" />
              ))}
            </div>
          )}

          {data && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard label="Đơn hôm nay" value={data.orders_today} href="/admin/orders" />
                <KpiCard
                  label="Doanh thu hôm nay"
                  value={formatVnd(data.revenue_today)}
                  tone={data.revenue_today > 0 ? "forest" : "ink"}
                />
                <KpiCard
                  label="Đơn chờ xác nhận"
                  value={data.pending_orders}
                  tone={data.pending_orders > 0 ? "honey" : "forest"}
                  href="/admin/orders?status=pending"
                />
                <KpiCard
                  label="Đánh giá chờ duyệt"
                  value={data.pending_reviews}
                  tone={data.pending_reviews > 0 ? "honey" : "forest"}
                  href="/admin/reviews"
                />
                <KpiCard
                  label="Hết hàng"
                  value={data.out_of_stock_variants}
                  tone={data.out_of_stock_variants > 0 ? "danger" : "forest"}
                  href="/admin/inventory-lots"
                />
                <KpiCard
                  label="Sắp hết hàng"
                  value={data.low_stock_variants}
                  tone={data.low_stock_variants > 0 ? "honey" : "forest"}
                  href="/admin/inventory-lots"
                />
                <KpiCard
                  label="Chênh lệch kho"
                  value={data.drift_count}
                  tone={data.drift_count > 0 ? "danger" : "forest"}
                  href="/admin/inventory-lots?tab=audit"
                />
              </div>

              <div className="mt-8">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-xl">Đơn mới nhất</h2>
                  <Link href="/admin/orders" className="text-sm font-medium text-forest hover:underline">
                    Mở xử lý đơn hàng →
                  </Link>
                </div>
                <div className="mt-3">
                  <DataTable
                    columns={recentColumns}
                    rows={data.recent_orders}
                    keyExtractor={(o) => o.id}
                    onRowClick={(o) => { router.push(`/admin/orders?open=${o.id}`); }}
                    rowAriaLabel={(o) => `Mở đơn ${o.order_code}`}
                    empty="Chưa có đơn hàng."
                  />
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <section className="space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <label className="text-sm">
              Từ ngày
              <input
                aria-label="Bán hàng từ ngày"
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="mt-1 block rounded border border-line bg-paper p-2"
              />
            </label>
            <label className="text-sm">
              Đến ngày
              <input
                aria-label="Bán hàng đến ngày"
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="mt-1 block rounded border border-line bg-paper p-2"
              />
            </label>
            <button
              type="button"
              onClick={() => void loadSales()}
              className="rounded-full border border-forest px-4 py-2 text-sm text-forest hover:bg-forest/8"
            >
              Xem báo cáo
            </button>
          </div>

          {salesError && <p role="alert" className="text-sm text-danger">{salesError}</p>}
          {salesLoading && !sales && <p className="text-sm text-ink-muted">Đang tải số liệu…</p>}

          {sales && (
            <>
              <p className="text-sm text-ink-muted">
                Theo ngày đặt đơn từ {sales.date_from} đến {sales.date_to} (giờ Việt Nam). Bấm vào từng ô hoặc dòng để xem danh sách đơn tương ứng.
              </p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[
                  ["Tổng số đơn", sales.orders, "all"],
                  ["Đơn đã hủy", sales.cancelled_orders, "cancelled"],
                  ["Giá trị đơn không hủy", formatVnd(sales.ordered_value), "ordered"],
                  ["Giá trị đơn đã giao", formatVnd(sales.delivered_value), "delivered"],
                  ["Giá trị đơn đã thanh toán", formatVnd(sales.paid_order_value), "paid"],
                  ["Giảm giá (đơn không hủy)", formatVnd(sales.discount), "discount"],
                ].map(([label, value, metric]) => (
                  <Link
                    key={String(label)}
                    href={reportHref(String(metric))}
                    className="rounded-xl border border-line bg-surface p-4 transition hover:border-forest/40 hover:bg-forest/5 focus-visible:outline-2 focus-visible:outline-forest"
                  >
                    <span className="text-sm text-ink-muted">{label}</span>
                    <strong className="mt-2 block text-xl">{value}</strong>
                  </Link>
                ))}
              </div>

              <DataTable
                rows={sales.statuses}
                keyExtractor={(r) => r.status}
                onRowClick={(r) => { router.push(reportHref("all", undefined, r.status)); }}
                rowAriaLabel={(r) => `Xem đơn trạng thái ${r.status}`}
                empty="Không có đơn hàng trong kỳ."
                columns={[
                  { key: "status", header: "Trạng thái", cell: (r) => <StatusBadge status={r.status} /> },
                  { key: "orders", header: "Số đơn", cell: (r) => r.orders },
                  { key: "amount", header: "Giá trị đơn", cell: (r) => formatVnd(r.amount) },
                ]}
              />

              <DataTable
                rows={sales.daily}
                keyExtractor={(r) => r.day}
                onRowClick={(r) => { router.push(reportHref("all", r.day)); }}
                rowAriaLabel={(r) => `Xem đơn ngày ${r.day}`}
                empty="Chưa có dữ liệu theo ngày."
                columns={[
                  { key: "day", header: "Ngày đặt", cell: (r) => r.day },
                  { key: "orders", header: "Tổng đơn", cell: (r) => <strong>{r.orders}</strong> },
                  {
                    key: "statuses",
                    header: "Trạng thái các đơn",
                    cell: (r) => (
                      <div className="flex flex-wrap gap-1.5">
                        {r.status_breakdown.map((item) => (
                          <StatusBadge
                            key={item.status}
                            status={item.status}
                            label={`${item.orders} · ${DAILY_STATUS_LABELS[item.status] ?? item.status}`}
                          />
                        ))}
                        {r.cod_pending_orders > 0 && (
                          <span className="inline-flex items-center rounded-full border border-danger/20 bg-danger/10 px-2.5 py-0.5 text-xs font-medium text-danger">
                            {r.cod_pending_orders} · COD chờ tiền
                          </span>
                        )}
                      </div>
                    ),
                  },
                  {
                    key: "handled",
                    header: "Tình trạng ngày",
                    cell: (r) => (
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                          r.handled ? "bg-forest/10 text-forest" : "bg-honey/15 text-ink"
                        }`}
                      >
                        {r.handled ? "Đã xử lý hết" : `Còn ${r.processing_orders + r.cod_pending_orders} đơn`}
                      </span>
                    ),
                  },
                  { key: "amount", header: "Giá trị đã giao", cell: (r) => formatVnd(r.delivered_value) },
                ]}
              />
            </>
          )}
        </section>
      )}
    </div>
  );
}
