export const adoptionLabels: Record<string, string> = {
  pending: "Chờ xác nhận",
  contacted: "Đã xác nhận",
  approved: "Đã liên hệ",
  completed: "Hoàn thành",
  rejected: "Từ chối",
  withdrawn: "Đã rút",
};
export const lifeLabels: Record<string, string> = { open: "Đang tìm", resolved: "Đã giải quyết", closed: "Đã đóng", expired: "Hết hạn" };

/** Public labels — found_pet kept only for tin cũ, hiển thị giống thất lạc. */
export const postTypeLabels: Record<string, string> = {
  lost_pet: "Cần tìm thú cưng",
  found_pet: "Cần tìm thú cưng",
  adoption: "Cần tìm người chăm sóc",
};

export const auditActionLabels: Record<string, string> = {
  create_post: "Đăng tin", edit: "Chỉnh sửa tin", reveal_contact: "Xem liên hệ",
  report: "Báo cáo tin", handle_report: "Xử lý báo cáo", moderate_approve: "Duyệt tin",
  moderate_reject: "Từ chối tin", moderate_hide: "Gỡ tin", lifecycle_close: "Đóng tin",
  lifecycle_renew: "Làm mới tin", lifecycle_resolve: "Xác nhận tin có kết quả",
  adoption_create: "Gửi hồ sơ nhận nuôi", adoption_contact: "Xác nhận hồ sơ",
  adoption_approve: "Đã liên hệ người nhận nuôi", adoption_complete: "Hoàn thành nhận nuôi",
  adoption_reject: "Từ chối hồ sơ nhận nuôi", adoption_withdraw: "Rút hồ sơ nhận nuôi",
};
export const auditStatusLabels: Record<string, string> = {
  ...lifeLabels, ...adoptionLabels, approved: "Đã duyệt", pending: "Chờ xử lý",
  rejected: "Đã từ chối", hidden: "Đã gỡ", dismissed: "Đã bỏ qua", action_taken: "Đã xử lý",
};
