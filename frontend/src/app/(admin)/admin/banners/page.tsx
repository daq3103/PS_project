"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, type HomeBannerSettings, type HomeBannerSlide } from "@/lib/api-client";
import { notify } from "@/lib/notifications";
import { HomeBannerCarousel } from "@/components/HomeBannerCarousel";

export default function HomeBannersAdminPage() {
  const [settings, setSettings] = useState<HomeBannerSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function load() {
    setLoading(true); setError("");
    try { setSettings(await api.adminHomeBanners()); }
    catch (e) { setError(e instanceof Error ? e.message : "Không tải được cấu hình banner."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  function change(next: HomeBannerSettings) { setSettings(next); setSaved(false); }
  function update(id: string, value: Partial<HomeBannerSlide>) {
    if (settings) change({...settings, slides: settings.slides.map(slide => slide.id === id ? {...slide, ...value} : slide)});
  }
  function move(index: number, delta: number) {
    if (!settings || index + delta < 0 || index + delta >= settings.slides.length) return;
    const slides = [...settings.slides]; [slides[index], slides[index + delta]] = [slides[index + delta], slides[index]];
    change({...settings, slides});
  }
  async function upload(file: File) {
    if (!settings || settings.slides.length >= 10) return;
    setError("");
    if (!file.size || file.size > 5_000_000 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      const message = "Chọn ảnh JPG, PNG hoặc WebP, tối đa 5 MB.";
      setError(message); notify(message, "error"); return;
    }
    setUploading(true);
    try {
      const image = await api.uploadHomeBanner(file);
      const slide: HomeBannerSlide = {id: crypto.randomUUID(), image_key: image.image_key, image_url: image.image_url,
        alt_text: file.name.replace(/\.[^.]+$/, "").slice(0, 150) || "Banner quảng cáo", href: "/shop", is_active: true};
      change({...settings, enabled: settings.slides.length === 0 ? true : settings.enabled, slides: [...settings.slides, slide]});
    } catch (e) { setError(e instanceof Error ? e.message : "Không tải được ảnh banner."); }
    finally { setUploading(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!settings) return;
    setSaving(true); setError("");
    try { setSettings(await api.saveHomeBanners(settings)); setSaved(true); }
    catch (e) { setError(e instanceof Error ? e.message : "Không lưu được banner."); }
    finally { setSaving(false); }
  }
  const busy = saving || uploading;
  return <div className="mx-auto max-w-5xl space-y-6">
    <header><h1 className="font-display text-3xl text-forest">Banner trang chủ</h1><p className="mt-2 text-sm text-ink-muted">Thay quảng cáo theo dịp, gắn đường dẫn và chọn thời gian chuyển ảnh. Bấm Lưu để cập nhật trang chủ.</p></header>
    {error && <p role="alert" className="rounded-xl border border-danger/20 bg-danger/5 p-3 text-sm text-danger">{error}</p>}
    {loading ? <p role="status">Đang tải cấu hình…</p> : !settings ? <button type="button" onClick={() => void load()} className="rounded-full bg-forest px-5 py-2 font-semibold text-white">Thử lại</button> : <>
      <form onSubmit={save}>
        <fieldset disabled={busy} className="space-y-5 disabled:opacity-70">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-surface p-5">
            <label className="flex items-center gap-3 text-sm font-semibold text-forest"><input type="checkbox" checked={settings.enabled} onChange={e => change({...settings, enabled: e.target.checked})} />Hiển thị banner trên trang chủ</label>
            <label className="flex items-center gap-2 text-sm">Tự chuyển sau<input aria-label="Số giây chuyển banner" type="number" required min={2} max={60} step={1} value={settings.interval_seconds} onChange={e => change({...settings, interval_seconds: Number(e.target.value)})} className="w-20 rounded-lg border border-line bg-paper px-3 py-2" />giây</label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-semibold text-ink">Ảnh quảng cáo ({settings.slides.length}/10)</h2><p className="mt-1 text-xs text-ink-muted">Ảnh ngang gợi ý 1600 × 600 px. JPG, PNG hoặc WebP, tối đa 5 MB/ảnh.</p></div>
            <label className={`inline-flex min-h-10 items-center rounded-full bg-forest px-4 py-2 text-sm font-semibold text-white ${settings.slides.length >= 10 ? "opacity-50" : "cursor-pointer hover:bg-forest-deep"}`}>
              {uploading ? "Đang tải ảnh…" : "Thêm ảnh banner"}
              <input aria-label="Thêm ảnh banner" className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || settings.slides.length >= 10} onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file); }} />
            </label>
          </div>
          {!settings.slides.length && <p className="rounded-xl border border-dashed border-line p-6 text-sm text-ink-muted">Chưa có ảnh quảng cáo. Trang chủ vẫn dùng giao diện giới thiệu hiện tại.</p>}
          <ol className="space-y-4">{settings.slides.map((slide, index) => <li key={slide.id} className="grid gap-4 rounded-2xl border border-line bg-surface p-4 md:grid-cols-[220px_1fr]">
            <div><img src={slide.image_url} alt={slide.alt_text || "Ảnh banner"} loading="lazy" className="aspect-[8/3] w-full rounded-lg border border-line bg-paper object-contain" /><p className="mt-2 text-xs font-semibold text-ink-muted">Banner {index + 1}</p></div>
            <div className="space-y-3">
              <label className="block text-sm">Mô tả ảnh<input aria-label={`Mô tả banner ${index + 1}`} required maxLength={150} value={slide.alt_text} onChange={e => update(slide.id, {alt_text: e.target.value})} className="mt-1 block w-full rounded-lg border border-line bg-paper p-2" /></label>
              <label className="block text-sm">Đường dẫn khi bấm vào ảnh<input aria-label={`Đường dẫn banner ${index + 1}`} maxLength={500} placeholder="/shop hoặc https://... (có thể để trống)" value={slide.href} onChange={e => update(slide.id, {href: e.target.value})} className="mt-1 block w-full rounded-lg border border-line bg-paper p-2" /></label>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label={`Hiển thị banner ${index + 1}`} checked={slide.is_active} onChange={e => update(slide.id, {is_active: e.target.checked})} />Hiển thị ảnh này</label>
                <div className="flex gap-2">
                  <button type="button" aria-label={`Đưa banner ${index + 1} lên`} disabled={index === 0} onClick={() => move(index, -1)} className="rounded-lg border border-line px-3 py-2 text-xs font-semibold text-forest disabled:opacity-40">↑ Lên</button>
                  <button type="button" aria-label={`Đưa banner ${index + 1} xuống`} disabled={index === settings.slides.length - 1} onClick={() => move(index, 1)} className="rounded-lg border border-line px-3 py-2 text-xs font-semibold text-forest disabled:opacity-40">↓ Xuống</button>
                  <button type="button" aria-label={`Xóa banner ${index + 1}`} onClick={() => { const slides = settings.slides.filter(item => item.id !== slide.id); change({...settings, enabled: slides.length === 0 ? false : settings.enabled, slides}); }} className="rounded-lg border border-danger/30 px-3 py-2 text-xs font-semibold text-danger">Xóa</button>
                </div>
              </div>
            </div>
          </li>)}</ol>
          <div className="flex flex-wrap items-center gap-4"><button type="submit" className="min-h-11 rounded-full bg-forest px-6 py-2 text-sm font-semibold text-white hover:bg-forest-deep disabled:opacity-50">{saving ? "Đang lưu…" : "Lưu banner"}</button>{saved && <p role="status" className="text-sm text-forest">Đã lưu. Trang chủ sẽ cập nhật trong ít giây.</p>}</div>
        </fieldset>
      </form>
      {settings.slides.some(slide => slide.is_active) && <section className="space-y-3"><div><h2 className="font-semibold text-ink">Xem trước</h2><p className="mt-1 text-xs text-ink-muted">Một ảnh sẽ đứng yên; nhiều ảnh tự trượt theo thời gian đã chọn. Chỉ hiện trên trang chủ khi đã bật hiển thị và bấm Lưu.</p></div><HomeBannerCarousel settings={{...settings, enabled: true}} /></section>}
    </>}
  </div>;
}
