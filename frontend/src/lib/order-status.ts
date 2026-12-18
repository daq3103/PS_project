import { notify } from "./notifications";

export const ORDER_STATUS_LABEL: Record<string, string> = {
  pending: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  packed: "Đã xác nhận",
  shipped: "Đã giao vận chuyển",
  delivered: "Hoàn thành",
  cancelled: "Đã hủy",
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  unpaid: "Chưa thanh toán", paid: "Đã thanh toán",
  underpaid: "Đã nhận một phần, cần kiểm tra số tiền",
  overpaid: "Đã thanh toán, cần đối chiếu khoản dư",
  refunded: "Đã hoàn tiền", partially_refunded: "Đã hoàn một phần",
};

export function isOrderFinished(status: string) {
  return status === "delivered" || status === "cancelled";
}


export function notifyPaymentChange(previous: {order_code: string; payment_status: string}, next: {payment_status: string}) {
  if (previous.payment_status === next.payment_status || !["paid", "overpaid"].includes(next.payment_status)) return;
  notify(next.payment_status === "overpaid" ? `Đơn ${previous.order_code}: đã nhận tiền, cần đối chiếu khoản dư.` : `Đơn ${previous.order_code}: đã xác nhận thanh toán.`,
    next.payment_status === "overpaid" ? "info" : "success", `payment:${previous.order_code}:${next.payment_status}`);
}
