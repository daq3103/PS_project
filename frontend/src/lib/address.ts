/** Accept free-form delivery addresses; detail is encouraged, not required. */
export function deliveryAddressError(value: string): string {
  const text = value.trim();
  if (!text) return "Vui lòng nhập địa chỉ nhận hàng.";
  if (text.length > 255) return "Địa chỉ tối đa 255 ký tự.";
  return "";
}
