"use client";

import Link from "next/link";
import type { OrderItemDto } from "@/lib/api-client";
import { groupOrderItems } from "@/lib/buy-now-print";

export function CustomerOrderItemsSummary({ items }: { items?: OrderItemDto[] | null }) {
  const groups = groupOrderItems(items);
  if (!groups.length) return null;
  return (
    <ul className="mt-2 space-y-1 border-t border-line/70 pt-2 text-xs text-ink-muted">
      {groups.map(({ item, children }) => (
        <li key={item.id}>
          <span className="text-ink">
            {item.product_name_snapshot} × {item.qty}
          </span>
          {item.print_text ? (
            <span className="ml-2 font-medium text-forest">
              Nội dung in: <span className="text-ink">{item.print_text}</span>
            </span>
          ) : null}
          {children.length > 0 && (
            <ul className="mt-0.5 space-y-0.5 pl-3">
              {children.map((child) => (
                <li key={child.id}>
                  <span>
                    • {child.product_name_snapshot} × {child.qty}
                  </span>
                  {child.print_text ? (
                    <span className="ml-1.5 font-medium text-forest">
                      · Nội dung in: <span className="text-ink">{child.print_text}</span>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

export function AdminOrderPrintSection({
  orderId,
  items,
}: {
  orderId: string;
  items: OrderItemDto[];
}) {
  const printedItems = items.filter((i) => Boolean(i.print_text));
  return (
    <div className="space-y-2 rounded-sm border border-line bg-paper/70 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-muted">Phiếu đóng gói & nội dung in</span>
        <Link
          href={`/admin/orders/${orderId}/print`}
          target="_blank"
          className="inline-flex items-center rounded-full border border-forest px-3 py-1 text-xs font-semibold text-forest hover:bg-forest/10"
        >
          In phiếu đơn
        </Link>
      </div>
      {printedItems.length > 0 && (
        <ul className="space-y-1 border-t border-line/70 pt-2">
          {printedItems.map((item) => (
            <li key={item.id} className="text-sm">
              <span className="text-ink-muted">{item.product_name_snapshot} (SL {item.qty}): </span>
              <strong className="font-semibold text-forest">
                Nội dung in: <span className="text-ink">{item.print_text}</span>
              </strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
