"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, type FreeShippingRule } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import type { ShippingProvince } from "@/lib/shipping-location";

type Draft = {
  id?: number;
  enabled: boolean;
  minimum: string;
  areas: { province_id: number; districts: string }[];
};

const newDraft = (): Draft => ({ enabled: true, minimum: "0", areas: [] });
const inputClass = "mt-1 block w-full rounded-lg border border-line bg-paper px-3 py-2";
const actionClass = "rounded-full border border-line px-3 py-1 text-sm text-forest disabled:opacity-50";

export function FreeShippingRules() {
  const [rules, setRules] = useState<FreeShippingRule[]>([]);
  const [provinces, setProvinces] = useState<ShippingProvince[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([api.adminFreeShippingRules(), api.communityLocations()]).then(([items, locations]) => {
      if (!active) return;
      setRules(items);
      setProvinces(locations.provinces);
      setReady(true);
    }).catch(err => {
      if (active) setError(err instanceof Error ? err.message : "Không tải được quy tắc miễn phí giao hàng.");
    });
    return () => { active = false; };
  }, []);

  function provinceName(id: number) {
    return provinces.find(province => province.id === id)?.name;
  }

  function edit(rule?: FreeShippingRule) {
    setError("");
    setMessage("");
    setDraft(rule ? {
      id: rule.id, enabled: rule.enabled, minimum: String(rule.minimum_subtotal),
      areas: rule.areas.map(area => ({ ...area, districts: area.districts.join(", ") })),
    } : newDraft());
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!draft || busy) return;
    if (!draft.areas.length) {
      setError("Hãy thêm ít nhất một tỉnh/thành phố.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const saved = await api.saveFreeShippingRule({
        enabled: draft.enabled,
        minimum_subtotal: Number(draft.minimum),
        areas: draft.areas.map(area => ({
          province_id: area.province_id,
          districts: area.districts.split(/[,\n]/).map(name => name.trim()).filter(Boolean),
        })),
      }, draft.id);
      setRules(current => draft.id ? current.map(rule => rule.id === saved.id ? saved : rule) : [...current, saved]);
      setDraft(null);
      setMessage("Đã lưu quy tắc.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không lưu được quy tắc.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    if (busy || !window.confirm("Xóa quy tắc miễn phí giao hàng này?")) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api.deleteFreeShippingRule(id);
      setRules(current => current.filter(rule => rule.id !== id));
      if (draft?.id === id) setDraft(null);
      setMessage("Đã xóa quy tắc.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không xóa được quy tắc.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Miễn phí giao hàng theo khu vực" className="mt-6 space-y-4 rounded-xl border border-line p-4">
      <h2 className="font-semibold text-forest">Miễn phí giao hàng theo khu vực</h2>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {message && <p role="status" className="text-sm text-forest">{message}</p>}
      {ready && <>
        {rules.length === 0 && <p className="text-sm text-ink-muted">Chưa có quy tắc.</p>}
        <ul className="divide-y divide-line">
          {rules.map(rule => <li key={rule.id} className="flex flex-wrap justify-between gap-3 py-3 text-sm">
            <div>
              <p className="font-medium">{rule.enabled ? "Đang bật" : "Đang tắt"} · Tiền hàng tối thiểu {formatVnd(rule.minimum_subtotal)}</p>
              {rule.areas.map(area => <p key={area.province_id}>
                {provinceName(area.province_id)} · {area.districts.join(", ") || "Toàn tỉnh/thành phố"}
              </p>)}
            </div>
            <div className="flex items-start gap-2">
              <button type="button" className={actionClass} disabled={busy} onClick={() => edit(rule)}>Sửa</button>
              <button type="button" className={actionClass} disabled={busy} onClick={() => void remove(rule.id)}>Xóa</button>
            </div>
          </li>)}
        </ul>
        {!draft && <button type="button" className={actionClass} disabled={busy} onClick={() => edit()}>Thêm quy tắc</button>}
      </>}
      {draft && <form onSubmit={save}>
        <fieldset disabled={busy} className="space-y-3">
          <legend className="mb-3 font-medium">{draft.id ? "Sửa quy tắc" : "Thêm quy tắc"}</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.enabled} onChange={event => setDraft({ ...draft, enabled: event.target.checked })} />
            Bật quy tắc
          </label>
          <label className="block text-sm">
            Tiền hàng tối thiểu trước giảm giá (VNĐ)
            <input type="number" className={inputClass} required min={0} max={2147483647} step={1}
              value={draft.minimum} onChange={event => setDraft({ ...draft, minimum: event.target.value })} />
          </label>
          <label className="block text-sm">
            Thêm tỉnh/thành phố
            <select className={inputClass} value="" onChange={event => {
              if (event.target.value) setDraft({ ...draft, areas: [...draft.areas, { province_id: Number(event.target.value), districts: "" }] });
            }}>
              <option value="">Chọn tỉnh/thành phố</option>
              {provinces.filter(p => !draft.areas.some(a => a.province_id === p.id)).map(province =>
                <option key={province.id} value={province.id}>{province.name}</option>
              )}
            </select>
          </label>
          {draft.areas.map(area => <div key={area.province_id} className="rounded-lg border border-line p-3">
            <label className="block text-sm">
              Quận/huyện tại {provinceName(area.province_id)}
              <textarea className={inputClass} rows={2} value={area.districts} onChange={event => {
                setDraft({ ...draft, areas: draft.areas.map(a => a.province_id === area.province_id ? { ...a, districts: event.target.value } : a) });
              }} />
              <span className="mt-1 block text-xs text-ink-muted">Để trống = cả tỉnh/thành. Nếu nhập quận/huyện (ngăn cách bằng dấu phẩy), hệ thống dò tên quận/huyện trong địa chỉ khách ghi.</span>
            </label>
            <button type="button" className={`mt-2 ${actionClass}`}
              onClick={() => setDraft({ ...draft, areas: draft.areas.filter(a => a.province_id !== area.province_id) })}>Bỏ tỉnh/thành phố này</button>
          </div>)}
          <div className="flex gap-2">
            <button type="submit" className="rounded-full bg-forest px-4 py-2 text-sm text-white">{busy ? "Đang lưu…" : "Lưu quy tắc"}</button>
            <button type="button" className={actionClass} onClick={() => { setDraft(null); setError(""); }}>Hủy</button>
          </div>
        </fieldset>
      </form>}
    </section>
  );
}
