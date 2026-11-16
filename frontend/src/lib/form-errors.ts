/** Helpers to turn API validation errors and typed numbers into plain-Vietnamese, field-level messages. */

export type FieldError = { field: string; label: string; message: string };

/** Map of backend field name (last path part, e.g. "weight_grams") → message to show under the input. */
export function fieldMessages(errors: FieldError[] | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const item of errors ?? []) {
    const leaf = item.field.split(".").filter(part => !/^\d+$/.test(part)).at(-1) ?? item.field;
    if (!(leaf in result)) result[leaf] = item.message;
  }
  return result;
}

/** Whole number of grams. Users often type "3,8" meaning kg, so explain instead of failing silently. */
export function parseGrams(text: string): { value?: number; error?: string } {
  const raw = text.trim();
  if (!raw) return { error: "Vui lòng nhập cân nặng theo gam (ví dụ 3,8 kg = 3800)." };
  if (/^\d+$/.test(raw)) {
    const value = Number(raw);
    return value > 0 ? { value } : { error: "Cân nặng phải lớn hơn 0. Nhập theo gam, ví dụ 3,8 kg = 3800." };
  }
  const decimal = raw.match(/^(\d+)[.,](\d+)$/);
  if (decimal) {
    const kg = Number(`${decimal[1]}.${decimal[2]}`);
    return { error: `Cân nặng phải là số nguyên tính bằng gam. Nếu ${decimal[1]},${decimal[2]} là kg thì nhập ${Math.round(kg * 1000)}.` };
  }
  return { error: "Cân nặng chỉ gồm chữ số, tính bằng gam (ví dụ 3,8 kg = 3800)." };
}

/** Whole VND amount. Accepts "70000" or "70.000". */
export function parseMoney(text: string, label: string): { value?: number; error?: string } {
  const raw = text.trim();
  if (!raw) return { error: `Vui lòng nhập ${label}.` };
  if (/^\d+$/.test(raw)) return { value: Number(raw) };
  if (/^\d{1,3}([.,]\d{3})+$/.test(raw)) return { value: Number(raw.replace(/[.,]/g, "")) };
  return { error: `${label[0].toUpperCase()}${label.slice(1)} phải là số tiền bằng đồng, chỉ gồm chữ số (ví dụ 70000).` };
}

/** Original price must be empty or >= sale price. */
export function checkOriginalPrice(sale: number | undefined, original: number | null | undefined): string | undefined {
  if (sale === undefined || original == null) return undefined;
  return original < sale
    ? "Giá gốc phải lớn hơn hoặc bằng giá bán hiện tại. Nếu không giảm giá, hãy để trống ô này."
    : undefined;
}
