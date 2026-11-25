type PriceVariant = {price: number; compare_at_price?: number | null; is_active: boolean};

export function saleInfo(price: number, original?: number | null) {
  if (!Number.isFinite(price) || price < 0 || original == null || !Number.isFinite(original) || original <= price) return null;
  const savings = original - price;
  const percent = Math.floor((savings * 100) / original);
  return {original, savings, percent, label: percent > 0 ? `-${percent}%` : "Giảm <1%"};
}

/** The crossed-out price and discount must belong to the same variant as the displayed price. */
export function lowestPriceVariant<T extends PriceVariant>(variants: T[]): T | undefined {
  return variants.filter(v => v.is_active).reduce<T | undefined>((best, v) => !best || v.price < best.price ? v : best, undefined);
}
