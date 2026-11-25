import type { OrderItemDto } from "./api-client";

export type BuyNowPrintData = {
  print_text?: string | null;
  combo_print_texts?: Record<string, string> | null;
};

function storageKey(variantId: string): string {
  return `pethome:buy_now_print:${variantId}`;
}

export function saveBuyNowPrintData(variantId: string, data: BuyNowPrintData | null): void {
  if (typeof window === "undefined" || !variantId) return;
  try {
    const hasSingle = Boolean(data?.print_text && data.print_text.trim());
    const hasCombo = Boolean(
      data?.combo_print_texts && Object.keys(data.combo_print_texts).length > 0,
    );
    if (!hasSingle && !hasCombo) {
      sessionStorage.removeItem(storageKey(variantId));
      return;
    }
    sessionStorage.setItem(
      storageKey(variantId),
      JSON.stringify({
        print_text: hasSingle ? data!.print_text!.trim() : undefined,
        combo_print_texts: hasCombo ? data!.combo_print_texts! : undefined,
      }),
    );
  } catch {
    /* sessionStorage unavailable */
  }
}

export function readBuyNowPrintData(variantId: string | null): BuyNowPrintData {
  if (typeof window === "undefined" || !variantId) return {};
  try {
    const raw = sessionStorage.getItem(storageKey(variantId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const record = parsed as Record<string, unknown>;
    const out: BuyNowPrintData = {};
    if (typeof record.print_text === "string" && record.print_text.trim()) {
      out.print_text = record.print_text.trim();
    }
    if (record.combo_print_texts && typeof record.combo_print_texts === "object") {
      const map: Record<string, string> = {};
      for (const [k, v] of Object.entries(record.combo_print_texts as Record<string, unknown>)) {
        if (typeof v === "string" && v.trim()) map[k] = v.trim();
      }
      if (Object.keys(map).length > 0) out.combo_print_texts = map;
    }
    return out;
  } catch {
    return {};
  }
}

export type GroupedOrderItem = {
  item: OrderItemDto;
  children: OrderItemDto[];
};

export function groupOrderItems(items?: OrderItemDto[] | null): GroupedOrderItem[] {
  if (!items?.length) return [];
  const ids = new Set(items.map((i) => i.id));
  const byParent = new Map<string, OrderItemDto[]>();
  const roots: OrderItemDto[] = [];
  for (const item of items) {
    if (item.parent_item_id && ids.has(item.parent_item_id)) {
      const list = byParent.get(item.parent_item_id) ?? [];
      list.push(item);
      byParent.set(item.parent_item_id, list);
    } else {
      roots.push(item);
    }
  }
  return roots.map((root) => ({
    item: root,
    children: byParent.get(root.id) ?? [],
  }));
}

export function sanitizeClientPrintText(raw: string): string {
  let out = "";
  for (const ch of raw) {
    if (ch === "\r" || ch === "\n" || ch === "\t") {
      out += " ";
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    if (code < 32 || (code >= 0x7f && code <= 0x9f) || code === 0x200b || code === 0xfeff) {
      continue;
    }
    out += ch;
  }
  return out.replace(/\s+/g, " ").trim();
}
