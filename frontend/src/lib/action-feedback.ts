import { notify, type NoticeTone } from "./notifications";

type Row = Record<string, unknown>;
function row(value: unknown): Row { return value && typeof value === "object" ? value as Row : {}; }
function body(value?: BodyInit | null): Row {
  try { return typeof value === "string" ? row(JSON.parse(value)) : {}; } catch { return {}; }
}
export function feedbackKey(path: string) {
  const p = path.split("?")[0];
  if (["/api/v1/auth/login", "/api/v1/auth/google"].includes(p)) return "action:login";
  if (p === "/api/v1/checkout" || p === "/api/v1/checkout/quote") return "action:checkout";
  if (p.includes("/admin/totp/")) return "action:totp";
  return `action:${p}`;
}
export function isFeedbackAction(path: string, method: string) {
  return !["GET", "HEAD", "OPTIONS"].includes(method)
    && !/^\/api\/v1\/(?:auth\/refresh|orders\/lookup)(?:[/?]|$)/.test(path);
}
export function actionFeedback(path: string, method: string, requestBody?: BodyInit | null, result?: unknown): {message: string; tone: NoticeTone} | null {
  if (!isFeedbackAction(path, method)) return null;
  const p = path.split("?")[0], data = row(result), input = body(requestBody);
  const success = (message: string) => ({message, tone: "success" as const});
  const info = (message: string) => ({message, tone: "info" as const});
  if (data.requires_totp === true) return info("Nhập mã xác thực 6 số để hoàn tất đăng nhập.");
  if (/\/products\/[^/]+\/video\/uploads$/.test(p)) return null; // The file has not been uploaded yet.
  if (p === "/api/v1/auth/login") return success("Đăng nhập thành công.");
  if (p === "/api/v1/auth/google") return success(input.link ? "Đã liên kết tài khoản Google." : "Đăng nhập Google thành công.");
  if (p === "/api/v1/auth/register") return success("Đăng ký tài khoản thành công.");
  if (p === "/api/v1/auth/logout") return success("Đã đăng xuất.");
  if (p.endsWith("/password-reset/request") || p.endsWith("/orders/tracking-link")) return info("Nếu thông tin khớp với tài khoản hoặc đơn hàng, email hướng dẫn sẽ được gửi. Vui lòng kiểm tra hộp thư.");
  if (p.endsWith("/password-reset/verify-code")) return success("Mã xác minh hợp lệ. Bạn có thể đặt mật khẩu mới.");
  if (p.endsWith("/password-reset/confirm")) return success("Đã đổi mật khẩu. Bạn có thể đăng nhập lại.");
  if (p.endsWith("/auth/me/email/request")) return info("Đã gửi yêu cầu xác minh email. Kiểm tra hộp thư để lấy mã.");
  if (p.endsWith("/auth/me/email/verify")) return success("Đã xác minh email khôi phục.");
  if (p === "/api/v1/auth/me") return success("Đã cập nhật hồ sơ.");
  if (p.endsWith("/totp/enroll")) return info("Đã tạo mã thiết lập. Nhập mã xác thực để hoàn tất bật bảo mật hai bước.");
  if (p.endsWith("/totp/verify")) return success("Đã bật xác thực hai bước.");
  if (p === "/api/v1/admin/home-banners/images") return info("Đã tải ảnh. Bấm Lưu banner để cập nhật trang chủ.");
  if (p === "/api/v1/admin/home-banners") return success("Đã lưu banner trang chủ.");
  if (p === "/api/v1/checkout/quote") return null;
  if (p === "/api/v1/checkout") {
    if (data.status === "cancelled") return info("Đơn hàng đã hủy.");
    if ((data.payment_method ?? input.payment_method) === "cod") return success("Đặt hàng thành công. Bạn có thể theo dõi trạng thái đơn.");
    if (data.payment_status === "paid") return success("Thanh toán thành công. Bạn có thể theo dõi trạng thái đơn.");
    if (data.payment_status === "overpaid") return info("Đã nhận tiền, cần đối chiếu khoản dư.");
    return info("Đơn đang chờ thanh toán. Vui lòng quét mã QR trên màn hình.");
  }
  if (/\/cart\/items(?:\/[^/]+)?$/.test(p)) return success(method === "POST" ? "Đã thêm sản phẩm vào giỏ hàng." : method === "DELETE" ? "Đã xóa sản phẩm khỏi giỏ hàng." : "Đã cập nhật số lượng trong giỏ hàng.");
  if (/\/me\/addresses(?:\/[^/]+)?$/.test(p)) return success(method === "DELETE" ? "Đã xóa địa chỉ." : input.is_default === true && Object.keys(input).length === 1 ? "Đã đặt địa chỉ mặc định." : "Đã lưu địa chỉ nhận hàng.");
  if (/\/orders\/[^/]+\/cancel$/.test(p)) return success("Đã hủy đơn hàng. Khoản tiền đã nhận sẽ được xử lý theo quy trình đối soát/hoàn tiền.");
  const orderActions: Record<string,string> = {confirm:"Đã xác nhận đơn hàng.",ship:"Đã giao đơn cho vận chuyển.",delivered:"Đã hoàn thành đơn hàng.","manual-shipment":"Đã lưu thông tin vận đơn."};
  const last = p.split("/").at(-1) || "";
  if (p.includes("/orders/") && orderActions[last]) return success(orderActions[last]);
  if (/\/video\/uploads\/[^/]+\/complete$/.test(p)) return success("Đã lưu video sản phẩm.");
  if (/\/products\/[^/]+\/video$/.test(p) && method === "DELETE") return success("Đã xóa video sản phẩm.");
  if (p.endsWith("/images/upload") || p.endsWith("/community/uploads")) return success("Đã tải ảnh lên.");
  if (p.endsWith("/receipts")) return success("Đã lưu chứng từ.");
  if (p.includes("/admin/records/") && p.endsWith("/restore")) return success("Đã khôi phục bản ghi.");
  if (p.includes("/admin/records/")) return success("Đã xóa bản ghi khỏi danh sách quản lý.");
  if (p.endsWith("/permissions")) return success("Đã cập nhật phân quyền tài khoản.");
  if (p.endsWith("/theme")) return success("Đã lưu màu chủ đạo giao diện.");
  if (p.endsWith("/stock/adjust")) return success("Đã ghi nhận điều chỉnh kho.");
  if (p.endsWith("/retry")) return info("Đã gửi yêu cầu chạy lại. Theo dõi kết quả trong Việc cần xử lý.");
  if (p.endsWith("/resolve")) return success("Đã lưu kết quả xử lý và đối soát.");
  if (p.includes("/support/tickets")) return success(p.endsWith("/messages") ? "Đã gửi phản hồi hỗ trợ." : method === "POST" ? "Đã gửi yêu cầu hỗ trợ." : "Đã cập nhật trạng thái hỗ trợ.");
  if (p.endsWith("/contact-reveal")) return info("Đã hiển thị thông tin liên hệ được phép chia sẻ.");
  if (p.endsWith("/adoption-requests")) return success("Đã gửi hồ sơ nhận nuôi. Vui lòng chờ người phụ trách xem xét.");
  if (p.endsWith("/withdraw")) return success("Đã gửi yêu cầu rút hồ sơ nhận nuôi.");
  if (/\/community\/(?:me\/)?notifications\/[^/]+\/read$/.test(p)) return success("Đã đánh dấu thông báo đã đọc.");
  if (p.includes("/community/")) return success(last === "moderate" || last === "handle" ? "Đã lưu kết quả xử lý tin báo." : last === "reports" ? "Đã gửi báo cáo. Ban quản trị sẽ xem xét." : method === "POST" && last === "posts" ? "Đã lưu tin. Tin sẽ hiển thị theo trạng thái duyệt." : "Đã cập nhật hồ sơ cộng đồng.");
  if (p.includes("/rescue/")) {
    if (p.endsWith("/messages")) return success("Đã gửi lời nhắn cho trạm.");
    if (p.endsWith("/reports")) return success("Đã gửi tin báo. Vui lòng chờ trạm xác nhận tiếp nhận.");
    if (p.endsWith("/donation-intents")) return info("Đã tạo thông tin hỗ trợ. Khoản tiền chỉ được ghi nhận sau khi trạm đối soát.");
    if (p.endsWith("/files") && method === "POST") return success("Đã tải tệp hồ sơ lên.");
    if (p.endsWith("/follow")) return success(input.allowed ? "Đã đăng ký nhận cập nhật về bé." : "Đã lưu bé quan tâm.");
    if (!p.includes("/admin/")) return success(method === "DELETE" ? "Đã gỡ thông tin theo yêu cầu." : "Đã ghi nhận thông tin. Theo dõi kết quả xử lý trong tài khoản.");
    return success("Đã lưu thay đổi trong quản lý trạm cứu hộ.");
  }
  if (/\/variants\/[^/]+\/restore$/.test(p)) return success("Đã khôi phục phân loại sản phẩm.");
  if (/\/variants\/[^/]+$/.test(p) && method === "DELETE") return success(data.mode === "soft" ? "Đã ẩn phân loại vào mục Đã xóa (có thể khôi phục)." : "Đã xóa hẳn phân loại sản phẩm.");
  const resources: Array<[RegExp,string]> = [[/\/combos(?:\/|$)/,"combo"],[/\/categories(?:\/|$)/,"danh mục"],[/\/variants(?:\/|$)/,"phân loại sản phẩm"],[/\/products(?:\/|$)/,"sản phẩm"],[/\/promotions(?:\/|$)/,"khuyến mãi"],[/\/lots(?:\/|$)/,"lô hàng"],[/\/shop-expenses(?:\/|$)/,"khoản chi"],[/\/shop\/navigation$/,"menu Shop"]];
  for (const [pattern,label] of resources) if (pattern.test(p)) return success(method === "DELETE" ? `Đã xóa ${label}.` : method === "POST" ? `Đã tạo ${label}.` : `Đã lưu ${label}.`);
  return success(method === "DELETE" ? "Đã xóa thông tin." : method === "POST" ? "Đã ghi nhận yêu cầu." : "Đã lưu thay đổi.");
}
export function notifyActionSuccess(path: string, method: string, requestBody?: BodyInit | null, result?: unknown) {
  const feedback = actionFeedback(path, method, requestBody, result);
  if (feedback) notify(feedback.message, feedback.tone, feedbackKey(path));
}
