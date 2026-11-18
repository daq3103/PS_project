export function contactPhoneError(value: string): string {
  const phone = value.trim();
  if (!phone) return "Vui lòng nhập số điện thoại liên hệ.";
  const domestic = phone.startsWith("+84") ? "0" + phone.slice(3) : phone;
  const vietnamese = /^0(?:[35789][0-9]{8}|2[0-9]{9})$/.test(domestic);
  const international = !phone.startsWith("+84") && /^\+[1-9][0-9]{8,14}$/.test(phone);
  if ((!vietnamese && !international) || new Set(phone.replace(/^\+/, "")).size < 2) {
    return "Số điện thoại chưa đúng định dạng. Số di động Việt Nam gồm 10 số, bắt đầu 03, 05, 07, 08 hoặc 09; số quốc tế cần bắt đầu bằng + và mã quốc gia.";
  }
  return "";
}
