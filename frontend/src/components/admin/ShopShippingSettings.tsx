"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";

export function ShopShippingSettings() {
  const [baseFee, setBaseFee] = useState("30000");
  const [flat, setFlat] = useState(true);
  const [perKg, setPerKg] = useState("0");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.adminShopShipping();
      setBaseFee(String(data.shipping_base_fee));
      setPerKg(String(data.shipping_per_kg_fee));
      setFlat(data.shipping_per_kg_fee === 0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được cấu hình phí ship.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage("");
    setError("");
    const base = Number(baseFee);
    const kg = flat ? 0 : Number(perKg);
    if (base < 0 || kg < 0) {
      setError("Phí không được âm.");
      setSaving(false);
      return;
    }
    try {
      await api.saveShopShipping({ shipping_base_fee: base, shipping_per_kg_fee: kg });
      setMessage("Đã lưu. Khách thấy mức mới khi tạo báo giá / đặt hàng mới.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lưu thất bại.");
    } finally {
      setSaving(false);
    }
  }

  const previewBase = Number(baseFee) || 0;
  const previewKg = flat ? 0 : Number(perKg) || 0;
  const exampleFee = previewBase + (previewKg > 0 ? previewKg : 0);

  if (loading) {
    return <p className="text-sm text-ink-muted" role="status">Đang tải phí giao hàng…</p>;
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-sm text-ink-muted">
        Số khách trả khi đặt hàng (không phải phí bạn trả hãng vận chuyển).
      </p>
      <label className="block text-sm">
        <span className="text-ink-muted">Phí cố định mỗi đơn (VNĐ)</span>
        <input
          type="number"
          min={0}
          required
          value={baseFee}
          onChange={(e) => setBaseFee(e.target.value)}
          className="mt-1 block w-full max-w-xs rounded-sm border border-line bg-paper px-2 py-1.5"
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={flat}
          onChange={(e) => setFlat(e.target.checked)}
          className="accent-forest"
        />
        Đồng giá toàn quốc (không cộng thêm theo kg)
      </label>
      {!flat && (
        <label className="block text-sm">
          <span className="text-ink-muted">Phụ thu mỗi kg (làm tròn lên, VNĐ)</span>
          <input
            type="number"
            min={0}
            value={perKg}
            onChange={(e) => setPerKg(e.target.value)}
            className="mt-1 block w-full max-w-xs rounded-sm border border-line bg-paper px-2 py-1.5"
          />
        </label>
      )}
      <p className="rounded-lg bg-moss/10 p-3 text-sm text-ink-muted">
        Ví dụ đơn nhẹ: khoảng <strong>{formatVnd(exampleFee)}</strong> phí ship
        {flat ? " (cố định)." : " (1 kg tối thiểu + phụ thu/kg)."}
      </p>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {message && <p role="status" className="text-sm text-forest">{message}</p>}
      <button
        type="submit"
        disabled={saving}
        className="rounded-full bg-forest px-5 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
      >
        {saving ? "Đang lưu…" : "Lưu phí giao hàng"}
      </button>
    </form>
  );
}