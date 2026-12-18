"use client";

import { FreeShippingRules } from "@/components/admin/FreeShippingRules";
import { ShopShippingSettings } from "@/components/admin/ShopShippingSettings";

export default function AdminShopShippingPage() {
  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-3xl text-forest">Phí giao hàng &amp; Free ship</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Thiết lập mức phí giao hàng mặc định và các khu vực áp dụng miễn phí vận chuyển cho khách.
        </p>
      </div>
      <div className="rounded-2xl border border-line bg-surface p-5">
        <ShopShippingSettings />
        <FreeShippingRules />
      </div>
    </div>
  );
}
