"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { PolicyMarkdown } from "@/components/PolicyMarkdown";
import { useAdminUser } from "@/components/admin/AdminUserContext";
import { api, ApiError, type AdminPolicy } from "@/lib/api-client";
import { fieldMessages } from "@/lib/form-errors";

const inputClass = "block w-full rounded-lg border border-line bg-paper px-3 py-2 text-sm text-ink";

export default function AdminPoliciesPage() {
  const user = useAdminUser();
  const [pages, setPages] = useState<AdminPolicy[]>([]);
  const [selected, setSelected] = useState<string>();
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (user && user.role !== "owner") return;
    let active = true;
    api.adminPolicies().then(items => {
      if (active) {
        setPages(items);
        setSelected(items[0]?.slug);
      }
    }).catch(error => {
      if (active) setLoadError(error instanceof Error ? error.message : "Không tải được danh sách chính sách.");
    });
    return () => { active = false; };
  }, [user]);

  if (user && user.role !== "owner") {
    return (
      <div className="max-w-xl rounded-2xl border border-line bg-surface p-6">
        <h1 className="font-display text-2xl text-forest">Chỉ quản trị viên mới chỉnh chính sách</h1>
        <p className="mt-3 text-sm text-ink-muted">Tài khoản quản lý theo nhóm quyền không cần vào mục này trong công việc hằng ngày.</p>
        <Link href="/admin/shop" className="mt-5 inline-block text-sm font-medium text-forest underline">Về tổng quan Shop</Link>
      </div>
    );
  }

  const page = pages.find(item => item.slug === selected);

  function updatePage(saved: AdminPolicy) {
    setPages(items => items.map(item => item.id === saved.id ? saved : item)
      .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id));
  }

  return (
    <div className="space-y-5">
      <h1 className="font-display text-3xl text-forest">Chính sách cửa hàng</h1>
      {loadError && <p role="alert" className="text-sm text-danger">{loadError}</p>}
      {!loadError && !page && <p role="status" className="text-sm text-ink-muted">Đang tải chính sách…</p>}
      {page && (
        <div className="grid gap-5 lg:grid-cols-[minmax(13rem,1fr)_3fr]">
          <ul aria-label="Danh sách trang chính sách" className="space-y-2">
            {pages.map(item => (
              <li key={item.slug}>
                <button
                  type="button"
                  aria-pressed={item.slug === selected}
                  onClick={() => setSelected(item.slug)}
                  className="w-full rounded-lg border border-line bg-surface p-3 text-left text-sm aria-pressed:border-forest"
                >
                  <span className="block font-semibold text-forest">{item.title}</span>
                  <span className="mt-1 block text-xs text-ink-muted">
                    Thứ tự {item.sort_order} · {item.is_published ? "Đã xuất bản" : "Chưa xuất bản"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <PolicyEditor key={page.id} page={page} onSave={updatePage} />
        </div>
      )}
    </div>
  );
}

function PolicyEditor({ page, onSave }: { page: AdminPolicy; onSave: (saved: AdminPolicy) => void }) {
  const [title, setTitle] = useState(page.title);
  const [content, setContent] = useState(page.content);
  const [published, setPublished] = useState(page.is_published);
  const [sortOrder, setSortOrder] = useState(String(page.sort_order));
  const [summary, setSummary] = useState(page.product_summary ?? "");
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMessage, setSavedMessage] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const hasSummary = page.slug === "doi-tra" || page.slug === "giao-hang";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setSavedMessage("");
    setFields({});
    try {
      const saved = await api.savePolicy(page.slug, {
        title, content, is_published: published, sort_order: Number(sortOrder),
        product_summary: hasSummary ? summary.trim() || null : page.product_summary,
      });
      onSave(saved);
      setTitle(saved.title);
      setSummary(saved.product_summary ?? "");
      setSavedMessage("Đã lưu chính sách.");
    } catch (error) {
      if (error instanceof ApiError) setFields(fieldMessages(error.fieldErrors));
      setError(error instanceof Error ? error.message : "Không lưu được chính sách.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="min-w-0 rounded-xl border border-line bg-surface p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="break-all text-ink-muted">/chinh-sach/{page.slug}</span>
        {page.is_published && <Link href={`/chinh-sach/${page.slug}`} className="text-forest underline">Xem trang công khai</Link>}
      </div>
      <fieldset disabled={saving} className="min-w-0 space-y-4">
        <label className="block space-y-1 text-sm font-medium">
          Tiêu đề
          <input className={inputClass} value={title} onChange={event => setTitle(event.target.value)} required maxLength={200} />
          <FieldError message={fields.title} />
        </label>
        <div className="flex flex-wrap items-end gap-4">
          <label className="block space-y-1 text-sm font-medium">
            Thứ tự hiển thị
            <input type="number" min={0} max={2_147_483_647} step={1} required className={`${inputClass} max-w-40`}
              value={sortOrder} onChange={event => setSortOrder(event.target.value)} />
            <FieldError message={fields.sort_order} />
          </label>
          <label className="flex items-center gap-2 py-2 text-sm font-medium">
            <input type="checkbox" checked={published} onChange={event => setPublished(event.target.checked)} />
            Xuất bản
            <FieldError message={fields.is_published} />
          </label>
        </div>
        {hasSummary && (
          <label className="block space-y-1 text-sm font-medium">
            Tóm tắt trên trang sản phẩm
            <input className={inputClass} value={summary} onChange={event => setSummary(event.target.value)} maxLength={120} />
            <FieldError message={fields.product_summary} />
          </label>
        )}
        <label className="block space-y-1 text-sm font-medium">
          Nội dung (Markdown)
          <textarea className={`${inputClass} font-mono`} value={content} rows={16} onChange={event => setContent(event.target.value)}
            required maxLength={100_000} />
          <FieldError message={fields.content} />
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="rounded-full bg-forest px-5 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {saving ? "Đang lưu…" : "Lưu chính sách"}
          </button>
          <button type="button" aria-expanded={preview} onClick={() => setPreview(!preview)} className="rounded-full border border-line px-4 py-2 text-sm text-forest">
            {preview ? "Ẩn xem trước" : "Xem trước"}
          </button>
          {savedMessage && <p role="status" className="text-sm text-forest">{savedMessage}</p>}
        </div>
      </fieldset>
      {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      {preview && <section aria-label="Xem trước nội dung" className="mt-5 rounded-lg border border-line p-4">
        <h2 className="mb-4 font-display text-2xl text-forest">{title}</h2>
        <PolicyMarkdown content={content} />
      </section>}
    </form>
  );
}

function FieldError({ message }: { message?: string }) {
  return message ? <span className="block text-sm text-danger">{message}</span> : null;
}
