export type ShippingProvince = { id: number; name: string };

export function shippingLocationKey(value: string) {
  return value.toLowerCase().replace(/đ/g, "d").normalize("NFKD")
    .replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ");
}
