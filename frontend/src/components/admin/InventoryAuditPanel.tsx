"use client";

import { useCallback, useEffect, useState } from "react";
import { api, type DriftReportOut, type StockMovementOut } from "@/lib/api-client";
import { STOCK_REASON_LABELS } from "@/lib/inventory-labels";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { FilterBar, FilterField } from "@/components/admin/FilterBar";
import { Drawer } from "@/components/admin/Drawer";

export function InventoryAuditPanel({
  onOpenLot,
}: {
  onOpenLot?: (lotId: string) => void;
}) {
  const [report, setReport] = useState<DriftReportOut | null>(null);
  const [movements, setMovements] = useState<StockMovementOut[]>([]);
  const [reason, setReason] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [moveLoading, setMoveLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedDrift, setSelectedDrift] = useState<DriftReportOut["lots"][number] | null>(null);
  const [selectedMovement, setSelectedMovement] = useState<StockMovementOut | null>(null);

  const loadDrift = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setReport(await api.adminDriftReport());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được báo cáo đối chiếu kho.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMovements = useCallback(async () => {
    setMoveLoading(true);
    try {
      const data = await api.adminListStockMovements({
        reason: reason || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        limit: 100,
      });
      setMovements(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được sổ kho.");
    } finally {
      setMoveLoading(false);
    }
  }, [reason, dateFrom, dateTo]);

  useEffect(() => {
    void loadDrift();
  }, [loadDrift]);

  useEffect(() => {
    void loadMovements();
  }, [loadMovements]);

  const skuLabel = (row: { sku?: string | null; sku_name?: string | null; variant_id: string | null }) => {
    if (row.sku) {
      return (
        <div>
          <p className="font-mono text-xs font-medium">{row.sku}</p>
          <p className="text-xs text-ink-muted">{row.sku_name}</p>
        </div>
      );
    }
    return <span className="font-mono text-xs">{row.variant_id?.slice(0, 8) ?? "—"}…</span>;
  };

  const driftColumns: Column<DriftReportOut["lots"][number]>[] = [
    { key: "lot", header: "Lô", cell: (l) => <span className="font-medium">{l.lot_no}</span> },
    {
      key: "variant",
      header: "SKU",
      cell: (l) => skuLabel(l),
    },
    { key: "on_hand", header: "Tồn", align: "right", cell: (l) => l.qty_on_hand },
    { key: "movements", header: "Tổng thay đổi", align: "right", cell: (l) => l.movements_sum },
    {
      key: "drift",
      header: "Chênh lệch",
      align: "right",
      cell: (l) =>
        l.drift !== 0 ? (
          <span className="font-semibold text-honey">{l.drift > 0 ? `+${l.drift}` : l.drift}</span>
        ) : (
          <span className="text-forest">Khớp</span>
        ),
    },
  ];

  const movementColumns: Column<StockMovementOut>[] = [
    {
      key: "time",
      header: "Thời gian",
      cell: (m) => new Date(m.created_at).toLocaleString("vi-VN"),
    },
    { key: "lot", header: "Lô", cell: (m) => m.lot_no },
    {
      key: "variant",
      header: "SKU",
      cell: (m) => skuLabel(m),
    },
    {
      key: "qty",
      header: "SL",
      align: "right",
      cell: (m) => (
        <span className={m.qty_delta > 0 ? "text-forest" : "text-danger"}>
          {m.qty_delta > 0 ? `+${m.qty_delta}` : m.qty_delta}
        </span>
      ),
    },
    {
      key: "reason",
      header: "Lý do",
      cell: (m) => STOCK_REASON_LABELS[m.reason] ?? m.reason,
    },
    { key: "note", header: "Ghi chú", cell: (m) => m.note ?? "—" },
  ];

  const movementDay = (row: StockMovementOut) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(row.created_at));
  const movementDayColors = new Map<string, number>();
  for (const row of movements) {
    const day = movementDay(row);
    if (!movementDayColors.has(day)) movementDayColors.set(day, movementDayColors.size % 2);
  }

  return (
    <div className="space-y-8">
      {selectedDrift && (
        <Drawer open onClose={() => setSelectedDrift(null)} title={`Đối chiếu lô ${selectedDrift.lot_no}`}>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-ink-muted">SKU</dt>
              <dd>{skuLabel(selectedDrift)}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Tồn thực tế</dt>
              <dd>{selectedDrift.qty_on_hand}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Tổng thay đổi trong sổ</dt>
              <dd>{selectedDrift.movements_sum}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Chênh lệch</dt>
              <dd className={selectedDrift.drift ? "font-semibold text-danger" : "text-forest"}>
                {selectedDrift.drift > 0 ? `+${selectedDrift.drift}` : selectedDrift.drift}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Gợi ý</dt>
              <dd>{selectedDrift.hint}</dd>
            </div>
            {selectedDrift.last_reason && (
              <div>
                <dt className="text-ink-muted">Bút toán gần nhất</dt>
                <dd>
                  {STOCK_REASON_LABELS[selectedDrift.last_reason] ?? selectedDrift.last_reason}
                  {selectedDrift.last_at
                    ? ` · ${new Date(selectedDrift.last_at).toLocaleString("vi-VN")}`
                    : ""}
                  {selectedDrift.last_note ? ` · ${selectedDrift.last_note}` : ""}
                </dd>
              </div>
            )}
          </dl>
          {onOpenLot && selectedDrift.drift !== 0 && (
            <button
              type="button"
              onClick={() => {
                onOpenLot(selectedDrift.lot_id);
                setSelectedDrift(null);
              }}
              className="mt-4 rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep"
            >
              Mở lô để điều chỉnh
            </button>
          )}
        </Drawer>
      )}
      {selectedMovement && (
        <Drawer open onClose={() => setSelectedMovement(null)} title={`Bút toán kho · ${selectedMovement.lot_no}`}>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-ink-muted">Thời gian</dt>
              <dd>{new Date(selectedMovement.created_at).toLocaleString("vi-VN")}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Lô / SKU</dt>
              <dd>{selectedMovement.lot_no} · {skuLabel(selectedMovement)}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Số lượng thay đổi</dt>
              <dd>{selectedMovement.qty_delta > 0 ? "+" : ""}{selectedMovement.qty_delta}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Lý do</dt>
              <dd>{STOCK_REASON_LABELS[selectedMovement.reason] ?? selectedMovement.reason}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Nguồn ghi nhận</dt>
              <dd>{selectedMovement.ref_type ?? "—"}{selectedMovement.ref_id ? ` · ${selectedMovement.ref_id}` : ""}</dd>
            </div>
            <div>
              <dt className="text-ink-muted">Ghi chú</dt>
              <dd className="whitespace-pre-wrap">{selectedMovement.note || "—"}</dd>
            </div>
          </dl>
        </Drawer>
      )}

      <div>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl text-forest">Đối chiếu số lượng trong kho</h2>
            <p className="mt-1 text-sm text-ink-muted">
              So sánh tồn hiện tại của từng lô với tổng các bút toán trong sổ.
              Chênh lệch = Tồn − Tổng thay đổi; khác 0 nghĩa là dữ liệu không khớp,
              bấm vào dòng để xem gợi ý nguyên nhân và mở lô điều chỉnh.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadDrift();
              void loadMovements();
            }}
            className="rounded-full border border-forest px-4 py-1.5 text-sm text-forest hover:bg-forest/8"
          >
            Chạy lại
          </button>
        </div>

        {error && <p className="mt-4 text-sm text-danger">{error}</p>}
        {loading && !report && <p className="mt-4 text-sm text-ink-muted">Đang kiểm tra…</p>}

        {report && !loading && (
          <div className="mt-4">
            <p className="mb-2 text-sm text-ink-muted">
              {report.lot_count} lô ·{" "}
              <span className={report.drift_count > 0 ? "font-semibold text-honey" : "text-forest"}>
                {report.drift_count} lệch
              </span>
            </p>
            <DataTable
              columns={driftColumns}
              rows={report.lots}
              keyExtractor={(l) => l.lot_id}
              onRowClick={setSelectedDrift}
              rowAriaLabel={(l) => `Xem đối chiếu lô ${l.lot_no}`}
              empty="Chưa có lô hàng để đối chiếu."
            />
          </div>
        )}
      </div>

      <div>
        <h2 className="font-display text-2xl text-forest">Sổ kho</h2>
        <div className="mt-3">
          <FilterBar>
            <FilterField label="Lý do">
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="rounded-sm border border-line bg-paper px-2 py-1.5"
              >
                <option value="">Tất cả</option>
                {Object.entries(STOCK_REASON_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </FilterField>
            <FilterField label="Từ ngày">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-sm border border-line bg-paper px-2 py-1.5"
              />
            </FilterField>
            <FilterField label="Đến ngày">
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-sm border border-line bg-paper px-2 py-1.5"
              />
            </FilterField>
          </FilterBar>
        </div>
        <div className="mt-4">
          <DataTable
            columns={movementColumns}
            rows={movements}
            keyExtractor={(m) => m.id}
            onRowClick={setSelectedMovement}
            rowAriaLabel={(m) => `Xem bút toán lô ${m.lot_no}`}
            rowClassName={(m, index) =>
              `${movementDayColors.get(movementDay(m)) ? "[&>td:first-child]:border-l-honey" : "[&>td:first-child]:border-l-forest"} [&>td:first-child]:border-l-4 ${
                index > 0 && movementDay(m) !== movementDay(movements[index - 1])
                  ? "border-t-2 border-forest/25"
                  : ""
              }`
            }
            loading={moveLoading}
            empty="Không có bút toán kho."
          />
        </div>
      </div>
    </div>
  );
}
