"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api,
  type InventoryLotOut,
  type StockMovementOut,
  type StockReceiptDetailOut,
  type StockReceiptOut,
  type WarehouseSkuOut,
} from "@/lib/api-client";
import { STOCK_REASON_LABELS } from "@/lib/inventory-labels";
import { formatVnd } from "@/lib/format";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { DeleteRecordButton } from "@/components/admin/DeleteRecordButton";
import { Drawer } from "@/components/admin/Drawer";
import { FilterBar, FilterField } from "@/components/admin/FilterBar";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { useConfirm } from "@/components/admin/ConfirmDialog";
import { InventoryAuditPanel } from "@/components/admin/InventoryAuditPanel";

type TabKey = "stock" | "lots" | "receipts" | "audit";
type ListViewMode = "active" | "archived";

const TABS: { key: TabKey; label: string; hint: string }[] = [
  { key: "stock", label: "Tồn kho", hint: "Còn bao nhiêu để bán?" },
  { key: "lots", label: "Lô hàng", hint: "Hàng vật lý đang ở đâu?" },
  { key: "receipts", label: "Phiếu nhập", hint: "Nhập từ nhà cung cấp nào?" },
  { key: "audit", label: "Sổ kho & đối chiếu", hint: "Ai đã động vào kho?" },
];

function todayVietnamDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function formatDateVi(value?: string | null): string {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("vi-VN");
}

type StockAlert = {
  id: string;
  product_name: string;
  title: string;
  sku: string;
  quantity: number;
  threshold: number;
};

type SkuStockRow = {
  sku: WarehouseSkuOut;
  available: number;
  latestReceived: string | null;
  alert: StockAlert | undefined;
};

type SkuSelection =
  | { kind: "existing"; skuId: string }
  | { kind: "new"; sku: string; name: string; unit: string };

const EMPTY_NEW_SKU = { sku: "", name: "", unit: "cái" };

async function ensureSkuId(selection: SkuSelection): Promise<string> {
  if (selection.kind === "existing") return selection.skuId;
  const created = await api.adminCreateWarehouseSku({
    sku: selection.sku,
    name: selection.name,
    unit: selection.unit,
  });
  return created.id;
}

export default function AdminInventoryLotsPage() {
  const [lots, setLots] = useState<InventoryLotOut[]>([]);
  const [skus, setSkus] = useState<WarehouseSkuOut[]>([]);
  const [archivedLots, setArchivedLots] = useState<InventoryLotOut[]>([]);
  const [archivedSkus, setArchivedSkus] = useState<WarehouseSkuOut[]>([]);
  const [receipts, setReceipts] = useState<StockReceiptOut[]>([]);
  const [stockAlerts, setStockAlerts] = useState<StockAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<TabKey>("stock");
  const [stockView, setStockView] = useState<ListViewMode>("active");
  const [lotView, setLotView] = useState<ListViewMode>("active");
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null);

  const [stockSearch, setStockSearch] = useState("");
  const [variantFilter, setVariantFilter] = useState("");
  const [receivedFrom, setReceivedFrom] = useState("");
  const [receivedTo, setReceivedTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "depleted">("all");

  const [selectedLot, setSelectedLot] = useState<InventoryLotOut | null>(null);
  const [drawerMode, setDrawerMode] = useState<"view" | "adjust">("view");
  const [createReceiptOpen, setCreateReceiptOpen] = useState(false);
  const [receiptDetail, setReceiptDetail] = useState<StockReceiptDetailOut | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const { confirm, dialog } = useConfirm();

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [
        lotsData,
        skusData,
        archivedLotsData,
        archivedSkusData,
        alerts,
        receiptsData,
      ] = await Promise.all([
        api.adminListInventoryLots(),
        api.adminListWarehouseSkus(),
        api.adminListInventoryLots({ archived_only: true }),
        api.adminListWarehouseSkus({ archived_only: true }),
        api.stockAlerts(),
        api.adminListStockReceipts(),
      ]);
      setLots(lotsData);
      setSkus(skusData);
      setArchivedLots(archivedLotsData);
      setArchivedSkus(archivedSkusData);
      setStockAlerts(alerts);
      setReceipts(receiptsData);
      setSelectedLot((old) => (old ? lotsData.find((lot) => lot.id === old.id) ?? null : null));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được dữ liệu kho");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const urlTab = sp.get("tab");
    if (urlTab === "lots" || urlTab === "receipts" || urlTab === "audit" || urlTab === "stock") {
      setTab(urlTab);
    } else if (sp.get("stock") === "low") {
      setTab("stock");
    }
    void load();
  }, [load]);

  const switchTab = useCallback((next: TabKey) => {
    setTab(next);
    window.history.replaceState(
      null,
      "",
      next === "stock" ? "/admin/inventory-lots" : `/admin/inventory-lots?tab=${next}`,
    );
  }, []);

  const openLotById = useCallback(
    (lotId: string) => {
      const lot = lots.find((l) => l.id === lotId);
      if (lot) {
        setSelectedLot(lot);
        setDrawerMode("view");
      }
    },
    [lots],
  );

  const openReceipt = useCallback(async (id: string) => {
    setReceiptLoading(true);
    try {
      setReceiptDetail(await api.adminGetStockReceipt(id));
    } finally {
      setReceiptLoading(false);
    }
  }, []);

  const viewLotsOfSku = useCallback(
    (skuCode: string) => {
      setVariantFilter(skuCode);
      switchTab("lots");
    },
    [switchTab],
  );

  const handleDeleteSku = useCallback(
    async (sku: WarehouseSkuOut) => {
      const linkedNote = sku.product_name
        ? ` SKU đang gán cho "${sku.product_name}" sẽ tự được gỡ liên kết khỏi sản phẩm.`
        : "";
      const ok = await confirm({
        title: `Xóa SKU ${sku.sku}`,
        message: `Xóa SKU "${sku.sku}" (${sku.name}) và ẩn các lô thuộc SKU này khỏi kho?${linkedNote} Bạn có thể khôi phục lại trong mục Đã xóa.`,
        confirmText: "Xóa",
        variant: "danger",
      });
      if (!ok) return;
      setBusyRecordId(sku.id);
      setError("");
      try {
        await api.removeAdminRecord("skus", sku.id);
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Không thể xóa SKU kho");
      } finally {
        setBusyRecordId(null);
      }
    },
    [confirm, load],
  );

  const handleRestoreSku = useCallback(
    async (sku: WarehouseSkuOut) => {
      setBusyRecordId(sku.id);
      setError("");
      try {
        await api.restoreAdminRecord("skus", sku.id);
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Không thể khôi phục SKU kho");
      } finally {
        setBusyRecordId(null);
      }
    },
    [load],
  );

  const handleDeleteLot = useCallback(
    async (lot: InventoryLotOut) => {
      const ok = await confirm({
        title: `Xóa lô ${lot.lot_no}`,
        message: `Xóa lô "${lot.lot_no}" (SKU ${lot.sku}, tồn ${lot.qty_on_hand} ${lot.unit}) khỏi danh sách kho? Lịch sử sổ kho vẫn được giữ để đối chiếu và có thể khôi phục lại trong mục Đã xóa.`,
        confirmText: "Xóa",
        variant: "danger",
      });
      if (!ok) return;
      setBusyRecordId(lot.id);
      setError("");
      try {
        await api.removeAdminRecord("lots", lot.id);
        setSelectedLot((cur) => (cur?.id === lot.id ? null : cur));
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Không thể xóa lô hàng");
      } finally {
        setBusyRecordId(null);
      }
    },
    [confirm, load],
  );

  const handleRestoreLot = useCallback(
    async (lot: InventoryLotOut) => {
      setBusyRecordId(lot.id);
      setError("");
      try {
        if (lot.sku_archived) {
          await api.restoreAdminRecord("skus", lot.sku_id);
        }
        if (lot.is_archived) {
          await api.restoreAdminRecord("lots", lot.id);
        }
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Không thể khôi phục lô hàng");
      } finally {
        setBusyRecordId(null);
      }
    },
    [load],
  );

  // ---- Tồn kho theo SKU kho ----
  const skuRows = useMemo(() => {
    const alertByVariant = new Map(stockAlerts.map((a) => [a.id, a]));
    const rows: SkuStockRow[] = skus.map((sku) => {
      const skuLots = lots.filter((l) => l.sku_id === sku.id && l.status === "active");
      const receivedDates = skuLots
        .map((l) => l.received_date)
        .filter((d): d is string => Boolean(d))
        .sort()
        .reverse();
      return {
        sku,
        available: sku.on_hand - sku.reserved,
        latestReceived: sku.latest_received_date ?? receivedDates[0] ?? null,
        alert: sku.variant_id ? alertByVariant.get(sku.variant_id) : undefined,
      };
    });
    const query = stockSearch.trim().toLocaleLowerCase("vi-VN");
    const filtered = query
      ? rows.filter((r) =>
          [r.sku.sku, r.sku.name, r.sku.product_name ?? "", r.sku.variant_title ?? ""].some((v) =>
            v.toLocaleLowerCase("vi-VN").includes(query),
          ),
        )
      : rows;
    const rank = (r: SkuStockRow) => {
      if (r.available <= 0) return 0;
      if (r.alert) return 1;
      return 2;
    };
    return filtered.sort((a, b) => rank(a) - rank(b) || a.sku.sku.localeCompare(b.sku.sku, "vi-VN"));
  }, [skus, lots, stockAlerts, stockSearch]);

  const filteredArchivedSkus = useMemo(() => {
    const query = stockSearch.trim().toLocaleLowerCase("vi-VN");
    if (!query) return archivedSkus;
    return archivedSkus.filter((s) =>
      [s.sku, s.name, s.product_name ?? "", s.variant_title ?? ""].some((v) =>
        v.toLocaleLowerCase("vi-VN").includes(query),
      ),
    );
  }, [archivedSkus, stockSearch]);

  // ---- Lô hàng ----
  const filteredLots = useMemo(() => {
    const query = variantFilter.trim().toLocaleLowerCase("vi-VN");
    return lots.filter((lot) => {
      if (
        query &&
        ![lot.sku, lot.sku_name, lot.lot_no].some((value) =>
          value?.toLocaleLowerCase("vi-VN").includes(query),
        )
      )
        return false;
      if (statusFilter !== "all" && lot.status !== statusFilter) return false;
      const receivedKey = lot.received_date ?? lot.created_at?.slice(0, 10) ?? "";
      if (receivedFrom && (!receivedKey || receivedKey < receivedFrom)) return false;
      if (receivedTo && (!receivedKey || receivedKey > receivedTo)) return false;
      return true;
    });
  }, [lots, variantFilter, statusFilter, receivedFrom, receivedTo]);

  const filteredArchivedLots = useMemo(() => {
    const query = variantFilter.trim().toLocaleLowerCase("vi-VN");
    return archivedLots.filter((lot) => {
      if (
        query &&
        ![lot.sku, lot.sku_name, lot.lot_no].some((value) =>
          value?.toLocaleLowerCase("vi-VN").includes(query),
        )
      )
        return false;
      const receivedKey = lot.received_date ?? lot.created_at?.slice(0, 10) ?? "";
      if (receivedFrom && (!receivedKey || receivedKey < receivedFrom)) return false;
      if (receivedTo && (!receivedKey || receivedKey > receivedTo)) return false;
      return true;
    });
  }, [archivedLots, variantFilter, receivedFrom, receivedTo]);

  const stockColumns: Column<SkuStockRow>[] = [
    {
      key: "sku",
      header: "SKU kho",
      cell: (r) => (
        <div>
          <p className="font-mono text-sm font-medium">{r.sku.sku}</p>
          <p className="text-xs text-ink-muted">{r.sku.name}</p>
        </div>
      ),
    },
    {
      key: "product",
      header: "Gán sản phẩm",
      cell: (r) =>
        r.sku.product_name ? (
          <div>
            <p className="font-medium">{r.sku.product_name}</p>
            <p className="text-xs text-ink-muted">{r.sku.variant_title}</p>
          </div>
        ) : (
          <StatusBadge status="draft" label="Chưa gán sản phẩm" />
        ),
    },
    {
      key: "on_hand",
      header: "Tồn",
      align: "right",
      cell: (r) => `${r.sku.on_hand} ${r.sku.unit}`,
    },
    {
      key: "reserved",
      header: "Đang giữ",
      align: "right",
      cell: (r) => `${r.sku.reserved} ${r.sku.unit}`,
    },
    {
      key: "available",
      header: "Khả dụng",
      align: "right",
      cell: (r) => (
        <span className={`font-semibold ${r.available <= 0 ? "text-danger" : ""}`}>
          {r.available} {r.sku.unit}
        </span>
      ),
    },
    {
      key: "received",
      header: "Ngày nhập gần nhất",
      cell: (r) => formatDateVi(r.latestReceived),
    },
    {
      key: "alert",
      header: "Cảnh báo",
      cell: (r) => {
        if (r.available <= 0) return <StatusBadge status="cancelled" label="Hết hàng" />;
        if (r.alert)
          return <StatusBadge status="pending" label={`Sắp hết (ngưỡng ${r.alert.threshold})`} />;
        return <span className="text-ink-muted">—</span>;
      },
    },
    {
      key: "actions",
      header: "",
      cell: (r) => (
        <button
          type="button"
          disabled={busyRecordId === r.sku.id || r.sku.reserved > 0}
          title={r.sku.reserved > 0 ? "SKU đang có hàng giữ cho đơn chưa giao" : "Xóa SKU khỏi kho"}
          onClick={(e) => {
            e.stopPropagation();
            void handleDeleteSku(r.sku);
          }}
          className="rounded-full border border-danger/30 px-2.5 py-1 text-xs text-danger hover:bg-danger/5 disabled:opacity-45"
        >
          {busyRecordId === r.sku.id ? "Đang xóa…" : "Xóa"}
        </button>
      ),
    },
  ];

  const archivedSkuColumns: Column<WarehouseSkuOut>[] = [
    {
      key: "sku",
      header: "SKU kho",
      cell: (s) => (
        <div>
          <p className="font-mono text-sm font-medium">{s.sku}</p>
          <p className="text-xs text-ink-muted">{s.name}</p>
        </div>
      ),
    },
    {
      key: "on_hand",
      header: "Tồn lưu trữ",
      align: "right",
      cell: (s) => `${s.on_hand} ${s.unit}`,
    },
    {
      key: "received",
      header: "Ngày nhập gần nhất",
      cell: (s) => formatDateVi(s.latest_received_date),
    },
    {
      key: "archived_at",
      header: "Thời gian xóa",
      cell: (s) => (s.archived_at ? new Date(s.archived_at).toLocaleString("vi-VN") : "—"),
    },
    {
      key: "actions",
      header: "",
      cell: (s) => (
        <button
          type="button"
          disabled={busyRecordId === s.id}
          onClick={(e) => {
            e.stopPropagation();
            void handleRestoreSku(s);
          }}
          className="rounded-full border border-forest/40 px-3 py-1 text-xs font-medium text-forest hover:bg-forest/8 disabled:opacity-50"
        >
          {busyRecordId === s.id ? "Đang khôi phục…" : "Khôi phục"}
        </button>
      ),
    },
  ];

  const lotColumns: Column<InventoryLotOut>[] = [
    {
      key: "lot",
      header: "Lô",
      cell: (l) => {
        const receipt = l.receipt_id ? receipts.find((r) => r.id === l.receipt_id) : null;
        return (
          <div>
            <p className="font-medium">{l.lot_no}</p>
            {receipt && <p className="text-xs text-ink-muted">Phiếu {receipt.receipt_no}</p>}
          </div>
        );
      },
    },
    {
      key: "sku",
      header: "SKU",
      cell: (l) => (
        <div>
          <p className="font-mono text-sm font-medium">{l.sku}</p>
          <p className="text-xs text-ink-muted">{l.sku_name}</p>
        </div>
      ),
    },
    {
      key: "product",
      header: "Sản phẩm",
      cell: (l) => {
        const sku = skus.find((s) => s.id === l.sku_id);
        return sku?.product_name ? (
          <div>
            <p className="font-medium">{sku.product_name}</p>
            <p className="text-xs text-ink-muted">{sku.variant_title}</p>
          </div>
        ) : (
          <StatusBadge status="draft" label="Chưa gán" />
        );
      },
    },
    { key: "on_hand", header: "Tồn", align: "right", cell: (l) => `${l.qty_on_hand} ${l.unit}` },
    {
      key: "reserved",
      header: "Đang giữ",
      align: "right",
      cell: (l) => `${l.qty_reserved} ${l.unit}`,
    },
    {
      key: "available",
      header: "Khả dụng",
      align: "right",
      cell: (l) => `${l.available ?? "—"} ${l.unit}`,
    },
    {
      key: "received",
      header: "Ngày nhập",
      cell: (l) => formatDateVi(l.received_date),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (l) =>
        l.status === "active" ? (
          <StatusBadge status="active" label="Còn hàng" />
        ) : l.status === "depleted" ? (
          <StatusBadge status="hidden" label="Đã hết" />
        ) : (
          <StatusBadge status={l.status} />
        ),
    },
    {
      key: "actions",
      header: "",
      cell: (l) => (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedLot(l);
              setDrawerMode("view");
            }}
            className="text-xs text-forest hover:underline"
          >
            Xem sổ
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSelectedLot(l);
              setDrawerMode("adjust");
            }}
            className="text-xs text-forest hover:underline"
          >
            Điều chỉnh
          </button>
          <button
            type="button"
            disabled={busyRecordId === l.id || l.qty_reserved > 0}
            title={l.qty_reserved > 0 ? "Lô đang giữ hàng cho đơn chưa giao" : "Xóa lô khỏi kho"}
            onClick={(e) => {
              e.stopPropagation();
              void handleDeleteLot(l);
            }}
            className="text-xs text-danger hover:underline disabled:opacity-45"
          >
            {busyRecordId === l.id ? "Đang xóa…" : "Xóa"}
          </button>
        </div>
      ),
    },
  ];

  const archivedLotColumns: Column<InventoryLotOut>[] = [
    {
      key: "lot",
      header: "Lô",
      cell: (l) => <span className="font-medium">{l.lot_no}</span>,
    },
    {
      key: "sku",
      header: "SKU",
      cell: (l) => (
        <div>
          <p className="font-mono text-sm font-medium">{l.sku}</p>
          <p className="text-xs text-ink-muted">{l.sku_name}</p>
        </div>
      ),
    },
    {
      key: "on_hand",
      header: "Tồn lưu trữ",
      align: "right",
      cell: (l) => `${l.qty_on_hand} ${l.unit}`,
    },
    {
      key: "received",
      header: "Ngày nhập",
      cell: (l) => formatDateVi(l.received_date),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (l) =>
        l.sku_archived ? (
          <StatusBadge status="draft" label="SKU đã xóa" />
        ) : (
          <StatusBadge status="hidden" label="Đã xóa" />
        ),
    },
    {
      key: "actions",
      header: "",
      cell: (l) => (
        <button
          type="button"
          disabled={busyRecordId === l.id}
          onClick={(e) => {
            e.stopPropagation();
            void handleRestoreLot(l);
          }}
          className="rounded-full border border-forest/40 px-3 py-1 text-xs font-medium text-forest hover:bg-forest/8 disabled:opacity-50"
        >
          {busyRecordId === l.id
            ? "Đang khôi phục…"
            : l.sku_archived && !l.is_archived
              ? "Khôi phục SKU"
              : "Khôi phục"}
        </button>
      ),
    },
  ];

  const receiptColumns: Column<StockReceiptOut>[] = [
    { key: "no", header: "Số phiếu", cell: (r) => <span className="font-medium">{r.receipt_no}</span> },
    { key: "supplier", header: "Nhà cung cấp", cell: (r) => r.supplier_name ?? "—" },
    { key: "lots", header: "Số lô", align: "right", cell: (r) => r.lot_count },
    { key: "qty", header: "Tổng SL", align: "right", cell: (r) => r.total_qty },
    {
      key: "value",
      header: "Giá trị nhập",
      align: "right",
      cell: (r) => formatVnd(r.total_value),
    },
    {
      key: "created",
      header: "Thời gian",
      cell: (r) => new Date(r.created_at).toLocaleString("vi-VN"),
    },
  ];

  return (
    <div className="space-y-6">
      {dialog}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-forest">Kho &amp; lô hàng</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Sản phẩm lẻ tự động tạo &amp; gắn SKU kho. Mọi lần nhập hàng đều lập Phiếu nhập (PN-...) kèm ngày nhập để xuất theo FIFO (nhập trước xuất trước) và đối chiếu giá vốn.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateReceiptOpen(true)}
          className="rounded-full bg-forest px-5 py-2 text-sm font-medium text-white hover:bg-forest-deep"
        >
          Nhập hàng (Tạo phiếu nhập)
        </button>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-line pb-2" role="tablist" aria-label="Mục kho hàng">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            title={t.hint}
            onClick={() => switchTab(t.key)}
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${
              tab === t.key
                ? "bg-forest text-white"
                : "border border-line bg-surface text-ink-muted hover:border-forest/40 hover:text-forest"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      {tab === "stock" && (
        <div className="space-y-4">
          {stockAlerts.length > 0 && (
            <section className="rounded-xl border border-honey/30 p-4">
              <h2 className="font-display text-xl">
                Mặt hàng hết hoặc sắp hết ({stockAlerts.length})
              </h2>
              <ul className="mt-3 divide-y divide-line">
                {stockAlerts.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                    <span>
                      {v.product_name} · {v.title} · <span className="font-mono text-xs">{v.sku}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <strong>
                        Còn {v.quantity} · Ngưỡng {v.threshold}
                      </strong>
                      <button
                        type="button"
                        className="text-forest underline"
                        onClick={() => viewLotsOfSku(v.sku)}
                      >
                        Xem các lô
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-ink-muted">
                Gồm cả mẫu chưa có lô nhập. Bấm Nhập hàng để tạo phiếu nhập bổ sung tồn kho.
              </p>
            </section>
          )}

          <FilterBar>
            <div className="inline-flex rounded-full border border-line bg-paper p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setStockView("active")}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  stockView === "active"
                    ? "bg-forest text-white"
                    : "text-ink-muted hover:text-forest"
                }`}
              >
                Đang dùng ({skus.length})
              </button>
              <button
                type="button"
                onClick={() => setStockView("archived")}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  stockView === "archived"
                    ? "bg-forest text-white"
                    : "text-ink-muted hover:text-forest"
                }`}
              >
                Đã xóa ({archivedSkus.length})
              </button>
            </div>
            <FilterField label="Tìm SKU">
              <input
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Mã SKU, tên hàng hoặc sản phẩm"
                className="w-56 rounded-sm border border-line bg-paper px-2 py-1.5 text-xs"
              />
            </FilterField>
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-full border border-forest px-4 py-1.5 text-sm text-forest hover:bg-forest/8"
            >
              Làm mới
            </button>
          </FilterBar>
          {stockView === "active" ? (
            <>
              <p className="text-xs text-ink-muted">
                Khả dụng = Tồn − Đang giữ (số đang giữ cho đơn chưa giao). SKU &quot;Chưa gán sản phẩm&quot; chưa bán được trên shop — gán ở trang Sản phẩm. Bấm vào dòng để xem các lô của SKU.
              </p>

              <DataTable
                columns={stockColumns}
                rows={skuRows}
                keyExtractor={(r) => r.sku.id}
                onRowClick={(r) => viewLotsOfSku(r.sku.sku)}
                rowAriaLabel={(r) => `Xem các lô của SKU ${r.sku.sku}`}
                loading={loading}
                empty="Chưa có SKU kho nào. Tạo sản phẩm hoặc bấm Nhập hàng để bắt đầu."
              />
            </>
          ) : (
            <>
              <p className="text-xs text-ink-muted">
                Các SKU kho đã xóa được lưu tại đây để dọn gọn danh sách. Bấm Khôi phục để đưa SKU và các lô của SKU quay lại kho.
              </p>
              <DataTable
                columns={archivedSkuColumns}
                rows={filteredArchivedSkus}
                keyExtractor={(s) => s.id}
                loading={loading}
                empty="Không có SKU kho nào trong mục Đã xóa."
              />
            </>
          )}
        </div>
      )}

      {tab === "lots" && (
        <div className="space-y-4">
          <FilterBar>
            <div className="inline-flex rounded-full border border-line bg-paper p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setLotView("active")}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  lotView === "active"
                    ? "bg-forest text-white"
                    : "text-ink-muted hover:text-forest"
                }`}
              >
                Đang dùng ({lots.length})
              </button>
              <button
                type="button"
                onClick={() => setLotView("archived")}
                className={`rounded-full px-3 py-1 font-medium transition ${
                  lotView === "archived"
                    ? "bg-forest text-white"
                    : "text-ink-muted hover:text-forest"
                }`}
              >
                Đã xóa ({archivedLots.length})
              </button>
            </div>
            <FilterField label="Lọc">
              <input
                value={variantFilter}
                onChange={(e) => setVariantFilter(e.target.value)}
                placeholder="Mã SKU, tên hàng hoặc mã lô"
                className="w-48 rounded-sm border border-line bg-paper px-2 py-1.5 font-mono text-xs"
              />
            </FilterField>
            <FilterField label="Từ ngày nhập">
              <input
                type="date"
                value={receivedFrom}
                onChange={(e) => setReceivedFrom(e.target.value)}
                className="rounded-sm border border-line bg-paper px-2 py-1.5 text-xs"
              />
            </FilterField>
            <FilterField label="Đến ngày nhập">
              <input
                type="date"
                value={receivedTo}
                onChange={(e) => setReceivedTo(e.target.value)}
                className="rounded-sm border border-line bg-paper px-2 py-1.5 text-xs"
              />
            </FilterField>
            {lotView === "active" && (
              <FilterField label="Trạng thái">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  className="rounded-sm border border-line bg-paper px-2 py-1.5"
                >
                  <option value="all">Tất cả</option>
                  <option value="active">Còn hàng</option>
                  <option value="depleted">Đã hết</option>
                </select>
              </FilterField>
            )}
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-full border border-forest px-4 py-1.5 text-sm text-forest hover:bg-forest/8"
            >
              Làm mới
            </button>
            <span className="flex-1" />
            <button
              type="button"
              onClick={() => setCreateReceiptOpen(true)}
              className="rounded-full bg-forest px-4 py-1.5 text-sm font-medium text-white hover:bg-forest-deep"
            >
              Tạo phiếu nhập
            </button>
          </FilterBar>
          {lotView === "active" ? (
            <>
              <p className="text-xs text-ink-muted">
                Khả dụng = Tồn − Đang giữ (số đang giữ cho đơn chưa giao). Khi đơn được đóng gói, hệ thống tự trừ tồn theo lô nhập trước xuất trước (FIFO).
              </p>

              <DataTable
                columns={lotColumns}
                rows={filteredLots}
                keyExtractor={(l) => l.id}
                onRowClick={(l) => {
                  setSelectedLot(l);
                  setDrawerMode("view");
                }}
                rowAriaLabel={(l) => `Mở sổ lô ${l.lot_no}`}
                loading={loading}
                empty="Không có lô hàng."
              />
            </>
          ) : (
            <>
              <p className="text-xs text-ink-muted">
                Các lô hàng đã xóa vẫn giữ nguyên lịch sử sổ kho. Bấm Khôi phục để đưa lô quay lại danh sách đang dùng.
              </p>
              <DataTable
                columns={archivedLotColumns}
                rows={filteredArchivedLots}
                keyExtractor={(l) => l.id}
                loading={loading}
                empty="Không có lô hàng nào trong mục Đã xóa."
              />
            </>
          )}
        </div>
      )}

      {tab === "receipts" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-muted">
              Mỗi phiếu nhập gom các lô hàng nhập cùng một lần từ nhà cung cấp, giúp đối chiếu giá vốn và công nợ.
            </p>
            <button
              type="button"
              onClick={() => setCreateReceiptOpen(true)}
              className="rounded-full bg-forest px-4 py-1.5 text-sm font-medium text-white hover:bg-forest-deep"
            >
              Tạo phiếu nhập
            </button>
          </div>
          <DataTable
            columns={receiptColumns}
            rows={receipts}
            keyExtractor={(r) => r.id}
            onRowClick={(r) => void openReceipt(r.id)}
            rowAriaLabel={(r) => `Xem phiếu nhập ${r.receipt_no}`}
            loading={loading || receiptLoading}
            empty="Chưa có phiếu nhập nào."
          />
        </div>
      )}

      {tab === "audit" && <InventoryAuditPanel onOpenLot={openLotById} />}

      {selectedLot && (
        <LotDrawer
          lot={selectedLot}
          mode={drawerMode}
          onChangeMode={setDrawerMode}
          onClose={() => setSelectedLot(null)}
          onMutated={load}
          receiptNo={
            selectedLot.receipt_id
              ? receipts.find((r) => r.id === selectedLot.receipt_id)?.receipt_no ?? null
              : null
          }
        />
      )}

      {createReceiptOpen && (
        <Drawer open onClose={() => setCreateReceiptOpen(false)} title="Tạo phiếu nhập">
          <CreateReceiptForm
            skus={skus}
            onCreated={() => {
              setCreateReceiptOpen(false);
              void load();
            }}
          />
        </Drawer>
      )}

      {receiptDetail && (
        <Drawer
          open
          onClose={() => setReceiptDetail(null)}
          title={`Phiếu nhập ${receiptDetail.receipt_no}`}
        >
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-ink-muted">Nhà cung cấp</dt>
                <dd>{receiptDetail.supplier_name ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Thời gian</dt>
                <dd>{new Date(receiptDetail.created_at).toLocaleString("vi-VN")}</dd>
              </div>
            </dl>
            {receiptDetail.note && (
              <p className="whitespace-pre-wrap rounded-sm border border-line bg-paper p-3 text-ink-muted">
                {receiptDetail.note}
              </p>
            )}
            <div className="overflow-hidden rounded-sm border border-line bg-surface">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-forest/5">
                  <tr>
                    <th className="px-3 py-2 text-ink-muted">Lô</th>
                    <th className="px-3 py-2 text-ink-muted">SKU</th>
                    <th className="px-3 py-2 text-right text-ink-muted">Nhập</th>
                    <th className="px-3 py-2 text-right text-ink-muted">Còn</th>
                    <th className="px-3 py-2 text-right text-ink-muted">Giá vốn</th>
                    <th className="px-3 py-2 text-ink-muted">Ngày nhập</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {receiptDetail.lots.map((lot) => (
                    <tr key={lot.id}>
                      <td className="px-3 py-2 font-medium">
                        {lot.lot_no}
                        {lot.is_archived && (
                          <span className="ml-1.5 inline-block rounded-full border border-line bg-paper px-1.5 py-0.5 text-[10px] font-normal text-ink-muted">
                            Đã xóa
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span className="font-mono text-xs">{lot.sku}</span> · {lot.sku_name}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {lot.qty_initial} {lot.unit}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {lot.qty_on_hand} {lot.unit}
                      </td>
                      <td className="px-3 py-2 text-right">{formatVnd(lot.unit_cost)}</td>
                      <td className="px-3 py-2">{formatDateVi(lot.received_date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Drawer>
      )}
    </div>
  );
}

function SkuPicker({
  skus,
  value,
  onChange,
}: {
  skus: WarehouseSkuOut[];
  value: SkuSelection;
  onChange: (v: SkuSelection) => void;
}) {
  const isNew = value.kind === "new";
  return (
    <div className="space-y-2">
      <label className="block text-sm">
        <span className="text-ink-muted">SKU kho</span>
        <select
          value={isNew ? "__new__" : value.skuId}
          onChange={(e) => {
            if (e.target.value === "__new__") {
              onChange({ kind: "new", ...EMPTY_NEW_SKU });
            } else {
              onChange({ kind: "existing", skuId: e.target.value });
            }
          }}
          required
          className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5"
        >
          <option value="" disabled>
            Chọn SKU trong kho
          </option>
          {skus.map((s) => (
            <option key={s.id} value={s.id}>
              {s.sku} · {s.name} ({s.unit}){s.variant_id ? "" : " — chưa gán SP"}
            </option>
          ))}
          <option value="__new__">+ Tạo SKU mới…</option>
        </select>
      </label>
      {isNew && (
        <div className="space-y-2 rounded-sm border border-forest/30 bg-forest/5 p-3">
          <p className="text-xs font-medium text-forest">SKU mới — sẽ được tạo trong kho khi lưu</p>
          <Field
            label="Mã SKU"
            value={value.sku}
            onChange={(v) => onChange({ ...value, sku: v })}
            required
            placeholder="VD: MEOW-2KG"
          />
          <Field
            label="Tên hàng"
            value={value.name}
            onChange={(v) => onChange({ ...value, name: v })}
            required
            placeholder="VD: Hạt cho mèo 2kg"
          />
        </div>
      )}
    </div>
  );
}

type ReceiptItemDraft = {
  key: number;
  selection: SkuSelection;
  lotNo: string;
  qty: string;
  unitCost: string;
  receivedDate: string;
};

function CreateReceiptForm({
  onCreated,
  skus,
}: {
  onCreated: () => void;
  skus: WarehouseSkuOut[];
}) {
  const emptyItem = useCallback(
    (key: number): ReceiptItemDraft => ({
      key,
      selection: { kind: "existing", skuId: "" },
      lotNo: "",
      qty: "",
      unitCost: "",
      receivedDate: todayVietnamDate(),
    }),
    [],
  );
  const [supplier, setSupplier] = useState("");
  const [note, setNote] = useState("");
  const [items, setItems] = useState<ReceiptItemDraft[]>([emptyItem(1)]);
  const [nextKey, setNextKey] = useState(2);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const updateItem = (key: number, patch: Partial<ReceiptItemDraft>) =>
    setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const skuIds: string[] = [];
      for (const row of items) {
        skuIds.push(await ensureSkuId(row.selection));
      }
      await api.adminCreateStockReceipt({
        supplier_name: supplier.trim() || undefined,
        note: note.trim() || undefined,
        items: items.map((r, i) => ({
          sku_id: skuIds[i],
          lot_no: r.lotNo.trim() || undefined,
          qty: Number(r.qty) || 0,
          unit_cost: Number(r.unitCost) || 0,
          received_date: r.receivedDate || undefined,
        })),
      });
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tạo phiếu nhập thất bại");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-xs text-ink-muted">
        Nhập 1 hay nhiều mặt hàng đều tạo 1 phiếu nhập (PN-...) để đầy đủ chứng từ và đối chiếu giá vốn.
      </p>
      <Field label="Nhà cung cấp" value={supplier} onChange={setSupplier} />
      <Field label="Ghi chú phiếu" value={note} onChange={setNote} />

      <div className="space-y-3">
        {items.map((item, index) => (
          <div key={item.key} className="space-y-3 rounded-sm border border-line bg-surface p-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Dòng {index + 1}</p>
              {items.length > 1 && (
                <button
                  type="button"
                  onClick={() => setItems((rows) => rows.filter((r) => r.key !== item.key))}
                  className="text-xs text-danger hover:underline"
                >
                  Bỏ dòng
                </button>
              )}
            </div>
            <SkuPicker
              skus={skus}
              value={item.selection}
              onChange={(v) => updateItem(item.key, { selection: v })}
            />
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="Số lượng"
                value={item.qty}
                onChange={(v) => updateItem(item.key, { qty: v })}
                type="number"
                required
              />
              <Field
                label="Giá vốn (đ)"
                value={item.unitCost}
                onChange={(v) => updateItem(item.key, { unitCost: v })}
                type="number"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field
                label="Ngày nhập"
                value={item.receivedDate}
                onChange={(v) => updateItem(item.key, { receivedDate: v })}
                type="date"
                required
              />
              <Field
                label="Mã lô"
                value={item.lotNo}
                onChange={(v) => updateItem(item.key, { lotNo: v })}
                placeholder="Tự tạo"
              />
            </div>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={() => {
          setItems((rows) => [...rows, emptyItem(nextKey)]);
          setNextKey((k) => k + 1);
        }}
        className="rounded-full border border-forest px-4 py-1.5 text-sm text-forest hover:bg-forest/8"
      >
        + Thêm dòng
      </button>

      {error && <p className="text-sm text-danger">{error}</p>}
      <button
        type="submit"
        disabled={saving}
        className="w-full rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
      >
        {saving ? "Đang lưu…" : "Tạo phiếu nhập"}
      </button>
    </form>
  );
}

function LotDrawer({
  lot,
  mode,
  onChangeMode,
  onClose,
  onMutated,
  receiptNo,
}: {
  lot: InventoryLotOut;
  mode: "view" | "adjust";
  onChangeMode: (mode: "view" | "adjust") => void;
  onClose: () => void;
  onMutated: () => void | Promise<void>;
  receiptNo: string | null;
}) {
  const [movements, setMovements] = useState<StockMovementOut[]>([]);
  const [loadingMovements, setLoadingMovements] = useState(false);
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState<"stocktake_adjust" | "damaged_adjust" | "manual_correct">(
    "stocktake_adjust",
  );
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { confirm, dialog } = useConfirm();
  const unit = lot.unit || "cái";

  const loadMovements = useCallback(async () => {
    setLoadingMovements(true);
    try {
      const data = await api.adminListStockMovements({
        lot_id: lot.id,
        limit: 50,
      });
      setMovements(data);
    } finally {
      setLoadingMovements(false);
    }
  }, [lot.id]);

  useEffect(() => {
    void loadMovements();
  }, [loadMovements]);

  async function adjust(e: React.FormEvent) {
    e.preventDefault();
    const ok = await confirm({
      title: "Xác nhận điều chỉnh",
      message: `Ghi điều chỉnh ${delta} ${unit} vào lô ${lot.lot_no}?`,
      confirmText: "Ghi",
    });
    if (!ok) return;
    setSaving(true);
    setError("");
    try {
      await api.adminAdjustStock({
        lot_id: lot.id,
        qty_delta: Number(delta) || 0,
        reason,
        note: note.trim(),
      });
      setDelta("");
      setNote("");
      await onMutated();
      await loadMovements();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Điều chỉnh thất bại");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer
      open
      onClose={onClose}
      title={mode === "adjust" ? `Điều chỉnh lô ${lot.lot_no}` : `Lô ${lot.lot_no}`}
    >
      {dialog}
      <div className="space-y-6">
        <p className="text-sm text-ink-muted">
          <span className="font-mono">{lot.sku}</span> · {lot.sku_name}
        </p>
        <div className="grid grid-cols-3 gap-4 text-sm">
          <div>
            <p className="text-ink-muted">Tồn</p>
            <p className="font-display text-xl">
              {lot.qty_on_hand} {unit}
            </p>
          </div>
          <div>
            <p className="text-ink-muted">Đang giữ</p>
            <p className="font-display text-xl">
              {lot.qty_reserved} {unit}
            </p>
          </div>
          <div>
            <p className="text-ink-muted">Khả dụng</p>
            <p className="font-display text-xl">
              {lot.available ?? "—"} {unit}
            </p>
          </div>
        </div>
        {lot.received_date && (
          <p className="text-sm text-ink-muted">Ngày nhập: {formatDateVi(lot.received_date)}</p>
        )}
        {receiptNo && <p className="text-sm text-ink-muted">Nhập theo phiếu {receiptNo}</p>}

        {mode === "view" && (
          <button
            type="button"
            onClick={() => onChangeMode("adjust")}
            className="rounded-full border border-forest px-4 py-1.5 text-sm text-forest hover:bg-forest/8"
          >
            Ghi điều chỉnh tồn kho
          </button>
        )}

        {mode === "adjust" && (
          <form onSubmit={adjust} className="rounded-sm border border-line bg-surface p-4">
            <h3 className="font-medium">Ghi điều chỉnh</h3>
            <div className="mt-3 grid gap-3">
              <Field
                label={`Số lượng thay đổi (${unit}) — nhập số dương để thêm, số âm để bớt`}
                value={delta}
                onChange={setDelta}
                type="number"
                required
              />
              <label className="text-sm">
                <span className="text-ink-muted">Lý do</span>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value as typeof reason)}
                  className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5"
                >
                  <option value="stocktake_adjust">Kiểm kê</option>
                  <option value="damaged_adjust">Hư hỏng</option>
                  <option value="manual_correct">Sửa tay</option>
                </select>
              </label>
              <Field
                label="Ghi chú (bắt buộc — giải thích vì sao điều chỉnh)"
                value={note}
                onChange={setNote}
                required
              />
            </div>
            {error && <p className="mt-3 text-sm text-danger">{error}</p>}
            <div className="mt-4 flex gap-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
              >
                {saving ? "Đang lưu…" : "Ghi điều chỉnh"}
              </button>
              <button
                type="button"
                onClick={() => onChangeMode("view")}
                className="rounded-full border border-line px-4 py-2 text-sm text-ink-muted hover:border-forest/40"
              >
                Quay lại
              </button>
            </div>
          </form>
        )}

        <div>
          <h3 className="font-medium">Sổ kho gần đây</h3>
          <div className="mt-2 overflow-hidden rounded-sm border border-line bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-forest/5">
                <tr>
                  <th className="px-3 py-2 text-ink-muted">Thời gian</th>
                  <th className="px-3 py-2 text-ink-muted">SL</th>
                  <th className="px-3 py-2 text-ink-muted">Lý do</th>
                  <th className="px-3 py-2 text-ink-muted">Ghi chú</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {loadingMovements ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-ink-muted">
                      Đang tải…
                    </td>
                  </tr>
                ) : movements.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-ink-muted">
                      Chưa có dữ liệu.
                    </td>
                  </tr>
                ) : (
                  movements.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-2">
                        {new Date(m.created_at).toLocaleString("vi-VN")}
                      </td>
                      <td
                        className={`px-3 py-2 font-mono ${
                          m.qty_delta > 0 ? "text-forest" : "text-danger"
                        }`}
                      >
                        {m.qty_delta > 0 ? `+${m.qty_delta}` : m.qty_delta}
                      </td>
                      <td className="px-3 py-2">{STOCK_REASON_LABELS[m.reason] ?? m.reason}</td>
                      <td className="px-3 py-2 text-ink-muted">{m.note ?? "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="border-t border-line pt-4">
          <p className="mb-2 text-xs text-ink-muted">
            Xóa chỉ ẩn lô khỏi danh sách quản lý; lịch sử kho và đơn hàng vẫn được giữ để đối chiếu và có thể khôi phục trong mục Đã xóa.
          </p>
          <DeleteRecordButton
            kind="lots"
            id={lot.id}
            onDeleted={() => {
              onClose();
              void onMutated();
            }}
          />
        </div>
      </div>
    </Drawer>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  required,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="block text-sm">
      <span className="text-ink-muted">{label}</span>
      <input
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5 outline-none focus:border-moss"
      />
    </label>
  );
}
