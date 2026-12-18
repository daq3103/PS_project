"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Drawer } from "@/components/admin/Drawer";
import {
  api,
  type PayOSPaymentSnapshot,
  type PayOSTransaction,
  type PayOSTransactionList,
  type PayOSTransactionStatus,
} from "@/lib/api-client";
import { formatVnd } from "@/lib/format";

const statuses: Record<PayOSTransactionStatus, string> = {
  matched: "Khớp đơn",
  amount_mismatch: "Lệch tiền",
  order_not_found: "Không tìm thấy đơn",
  duplicate: "Trùng lặp",
};

const providerStatuses: Record<string, string> = {
  PENDING: "Chờ thanh toán",
  PAID: "Đã thanh toán",
  CANCELLED: "Đã hủy",
  EXPIRED: "Đã hết hạn",
  PROCESSING: "Đang xử lý",
  UNDERPAID: "Thiếu tiền",
  OVERPAID: "Thừa tiền",
};

const dateTime = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "medium",
  timeZone: "Asia/Ho_Chi_Minh",
});

const columns: Column<PayOSTransaction>[] = [
  {
    key: "time",
    header: "Web nhận lúc",
    cell: (row) => (
      <time className="whitespace-nowrap" dateTime={row.received_at}>
        {dateTime.format(new Date(row.received_at))}
      </time>
    ),
  },
  {
    key: "amount",
    header: "Số tiền",
    align: "right",
    cell: (row) => <span className="whitespace-nowrap tabular-nums">{formatVnd(row.amount)}</span>,
  },
  {
    key: "order",
    header: "Mã payOS / Đơn shop",
    cell: (row) => (
      <div className="whitespace-nowrap">
        <p className="font-mono">{row.order_code}</p>
        {row.order_id ? (
          <Link href={`/admin/orders?open=${row.order_id}`} className="text-forest underline">
            {row.shop_order_code ?? "Mở đơn"}
          </Link>
        ) : row.shop_order_code}
      </div>
    ),
  },
  {
    key: "description",
    header: "Nội dung chuyển khoản",
    cell: (row) => <p className="min-w-32 max-w-64 break-words">{row.description ?? "—"}</p>,
  },
  {
    key: "reference",
    header: "Mã tham chiếu",
    cell: (row) => <span className="font-mono [overflow-wrap:anywhere]">{row.reference}</span>,
  },
  {
    key: "account",
    header: "Tài khoản chuyển",
    cell: (row) =>
      row.counter_account_name || row.counter_account_number ? (
        <div className="min-w-28 [overflow-wrap:anywhere]">
          <p>{row.counter_account_name}</p>
          <p className="font-mono">{row.counter_account_number}</p>
        </div>
      ) : "—",
  },
  {
    key: "status",
    header: "Trạng thái",
    cell: (row) => (
      <span
        className={`whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium ${
          row.status === "matched" ? "bg-forest/10 text-forest" : "bg-ink/5 text-ink"
        }`}
      >
        {row.status_label}
      </span>
    ),
  },
];

type LoadResult<T> = { data?: T; error?: string };

function PayOSLookup({ orderCode, onClose }: { orderCode: string; onClose: () => void }) {
  const [result, setResult] = useState<LoadResult<PayOSPaymentSnapshot>>({});

  useEffect(() => {
    const controller = new AbortController();
    api.adminLookupPayOSTransaction(orderCode, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ data }); },
      (error: Error) => { if (!controller.signal.aborted) setResult({ error: error.message }); },
    );
    return () => controller.abort();
  }, [orderCode]);

  const snapshot = result.data;
  return (
    <Drawer open onClose={onClose} title={`Đối chiếu payOS · ${orderCode}`}>
      {result.error && <p role="alert" className="text-danger">{result.error}</p>}
      {!snapshot && !result.error && <p role="status" className="text-ink-muted">Đang tra từ payOS…</p>}
      {snapshot && (
        <>
          <dl className="grid grid-cols-2 gap-3 rounded-md border border-line bg-surface p-4 text-sm">
            <dt>Trạng thái payOS</dt>
            <dd>{providerStatuses[snapshot.status] ?? snapshot.status}</dd>
            <dt>Số tiền yêu cầu</dt>
            <dd>{formatVnd(snapshot.amount)}</dd>
            <dt>Số tiền đã nhận</dt>
            <dd>{formatVnd(snapshot.amountPaid)}</dd>
          </dl>
          <h3 className="mb-2 mt-6 font-medium">Giao dịch payOS ghi nhận</h3>
          {snapshot.transactions.length ? (
            <ul className="divide-y divide-line rounded-md border border-line bg-surface text-sm">
              {snapshot.transactions.map((receipt, index) => (
                <li className="flex flex-wrap justify-between gap-2 p-3" key={`${receipt.reference}-${index}`}>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="font-mono">{receipt.reference}</p>
                    {receipt.description && <p className="text-ink-muted">{receipt.description}</p>}
                  </div>
                  <p className="whitespace-nowrap tabular-nums">{formatVnd(receipt.amount)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-muted">payOS chưa ghi nhận giao dịch.</p>
          )}
        </>
      )}
    </Drawer>
  );
}

export function PayOSTransactionsPanel() {
  const [status, setStatus] = useState<PayOSTransactionStatus | "">("");
  const [result, setResult] = useState<LoadResult<PayOSTransactionList>>({});
  const [lookupCode, setLookupCode] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api.adminPayOSTransactions(status || undefined, controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResult({ data }); },
      (error: Error) => { if (!controller.signal.aborted) setResult({ error: error.message }); },
    );
    return () => controller.abort();
  }, [status]);

  const tableColumns = [
    ...columns,
    {
      key: "lookup",
      header: "Đối chiếu",
      cell: (row: PayOSTransaction) => (
        <button
          type="button"
          className="whitespace-nowrap rounded-full border border-forest px-3 py-1 text-forest hover:bg-forest/8"
          onClick={() => setLookupCode(row.order_code)}
          aria-label={`Tra lại từ payOS cho mã ${row.order_code}`}
        >
          Tra lại từ payOS
        </button>
      ),
    },
  ];

  return (
    <div>
      <p className="text-sm text-ink-muted">
        Tối đa 30 lượt báo tiền về gần nhất mà website đã nhận từ payOS (giờ Việt Nam).
      </p>
      <div className="mb-4 mt-4 flex flex-wrap items-end justify-between gap-4">
        <label className="grid gap-1 text-sm">
          Trạng thái
          <select
            className="rounded-sm border border-line bg-surface px-3 py-2"
            value={status}
            onChange={(event) => {
              setResult({});
              setStatus(event.target.value as PayOSTransactionStatus | "");
            }}
          >
            <option value="">Tất cả trạng thái</option>
            {Object.entries(statuses).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        {result.data && (
          <p className="text-sm" aria-live="polite">
            Tổng tiền khớp đơn đang hiển thị{" "}
            <strong className="ml-1 tabular-nums text-forest">{formatVnd(result.data.matched_total)}</strong>
          </p>
        )}
      </div>
      {result.error && <p className="mb-4 text-sm text-danger" role="alert">{result.error}</p>}
      {!result.error && (
        <DataTable
          columns={tableColumns}
          rows={result.data?.items ?? []}
          keyExtractor={(row) => String(row.id)}
          loading={!result.data}
          empty="Chưa có giao dịch payOS nào."
        />
      )}
      {lookupCode && <PayOSLookup orderCode={lookupCode} onClose={() => setLookupCode(null)} />}
    </div>
  );
}
