"use client";

import { useEffect, useState } from "react";
import { api, type OperationsReport } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { useAdminUser } from "@/components/admin/AdminUserContext";
import { useConfirm } from "@/components/admin/ConfirmDialog";
import { PayOSTransactionsPanel } from "@/components/admin/PayOSTransactionsPanel";

const TASK: Record<string, string> = {
  send_order_confirmation_email: "Gửi email xác nhận đơn",
  send_order_status_email: "Gửi email cập nhật trạng thái",
  create_vietqr_payment: "Tạo liên kết thanh toán QR",
  notify_shop_order: "Thông báo đơn mới cho shop",
};

const KIND: Record<string, string> = {
  refund_required: "Cần hoàn tiền (đơn đã hủy)",
  overpayment: "Khách chuyển khoản dư",
};

export default function OperationsPage() {
  const user = useAdminUser();
  const canViewOperations =
    user == null
    || user.role === "owner"
    || user.staff_permissions?.includes("warehouse") === true;

  const [report, setReport] = useState<OperationsReport | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const { confirm, dialog } = useConfirm();

  async function load() {
    setReport(await api.operations());
  }

  useEffect(() => {
    if (!canViewOperations) return;
    load().catch((e) =>
      setError(e instanceof Error ? e.message : "Không tải được dữ liệu đối soát."),
    );
  }, [canViewOperations]);

  async function retryJob(id: string) {
    setBusyId(id);
    setError("");
    try {
      await api.retryOperation(id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Chưa chạy lại được công việc.");
    } finally {
      setBusyId(null);
    }
  }

  async function markCaseResolved(c: OperationsReport["cases"][number]) {
    const ok = await confirm({
      title: "Xác nhận đã xử lý khoản tiền",
      message: `Đánh dấu đã hoàn/đối soát xong ${formatVnd(c.amount)} cho đơn ${c.order_code}?`,
      confirmText: "Đã xử lý",
    });
    if (!ok) return;
    const note = window.prompt("Ghi chú / mã giao dịch (không bắt buộc):") ?? "";
    setBusyId(c.id);
    setError("");
    try {
      await api.resolveOperation(c.id, note.trim());
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Chưa lưu được kết quả.");
    } finally {
      setBusyId(null);
    }
  }

  const openCases = report?.cases ?? [];
  const failedJobs = (report?.jobs ?? []).filter((j) => j.status === "failed");

  return (
    <div className="space-y-6">
      {dialog}
      <div>
        <h1 className="font-display text-3xl text-forest">Giao dịch &amp; Đối soát</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Tra cứu lịch sử chuyển khoản QR (payOS) và xử lý nhanh các khoản cần hoàn tiền (nếu có).
        </p>
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      {canViewOperations && (openCases.length > 0 || failedJobs.length > 0) && (
        <div className="space-y-4">
          {openCases.length > 0 && (
            <section className="rounded-2xl border border-honey/40 bg-honey/5 p-5">
              <h2 className="font-display text-xl text-forest">
                Khoản tiền cần hoàn / đối chiếu ({openCases.length})
              </h2>
              <ul className="mt-3 divide-y divide-line">
                {openCases.map((c) => (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                  >
                    <div>
                      <p className="font-semibold">
                        {c.order_code} · {KIND[c.kind] ?? "Cần kiểm tra"}
                      </p>
                      <p className="text-ink-muted">
                        {formatVnd(c.amount)} · {new Date(c.created_at).toLocaleString("vi-VN")}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === c.id}
                      onClick={() => void markCaseResolved(c)}
                      className="rounded-full bg-forest px-4 py-1.5 text-xs font-medium text-white hover:bg-forest-deep disabled:opacity-50"
                    >
                      {busyId === c.id ? "Đang lưu…" : "Đánh dấu đã xử lý"}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {failedJobs.length > 0 && (
            <section className="rounded-2xl border border-danger/30 bg-danger/5 p-5">
              <h2 className="font-display text-xl text-danger">
                Tác vụ hệ thống lỗi ({failedJobs.length})
              </h2>
              <ul className="mt-3 divide-y divide-line">
                {failedJobs.map((j) => (
                  <li
                    key={j.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                  >
                    <div>
                      <p className="font-semibold">{TASK[j.task] ?? j.task}</p>
                      <p className="text-xs text-ink-muted">Đã thử {j.attempts} lần</p>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === j.id}
                      onClick={() => void retryJob(j.id)}
                      className="rounded-full border border-forest bg-surface px-4 py-1.5 text-xs font-medium text-forest hover:bg-forest/8 disabled:opacity-50"
                    >
                      {busyId === j.id ? "Đang chạy…" : "Thử lại"}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <PayOSTransactionsPanel />
    </div>
  );
}
