"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  api,
  ApiError,
  type ComboAdminDto,
  type ProductDto,
  type ProductImageUpdateIn,
  type VariantDto,
} from "@/lib/api-client";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { DeleteRecordButton } from "@/components/admin/DeleteRecordButton";
import { Drawer } from "@/components/admin/Drawer";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { ValidatedForm } from "@/components/ValidatedForm";
import { checkOriginalPrice, parseMoney } from "@/lib/form-errors";
import { formatVnd } from "@/lib/format";
import { slugify } from "@/lib/slugify";

type PickedComponent = {
  component_variant_id: string;
  product_name: string;
  variant_title: string;
  sku: string;
  unit_price: number;
  available_qty: number;
  qty: number;
};

export default function AdminCombosPage() {
  const [combos, setCombos] = useState<ComboAdminDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<ComboAdminDto | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const list = await api.adminListCombos();
      setCombos(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được danh sách combo.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleComboStatus(combo: ComboAdminDto) {
    setError("");
    const nextStatus = combo.status === "active" ? "hidden" : "active";
    try {
      await api.adminUpdateCombo(combo.id, { status: nextStatus });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không đổi được trạng thái combo.");
    }
  }

  const columns: Column<ComboAdminDto>[] = [
    {
      key: "delete",
      header: "",
      cell: (c) => <DeleteRecordButton kind="products" id={c.id} onDeleted={load} />,
    },
    {
      key: "image",
      header: "",
      width: "w-16",
      cell: (c) => {
        const src = c.images?.[0]?.r2_url;
        return src ? (
          <img src={src} alt="" className="h-12 w-12 rounded-sm object-cover" />
        ) : (
          <div className="flex h-12 w-12 items-center justify-center rounded-sm bg-line text-xs text-ink-muted">
            —
          </div>
        );
      },
    },
    {
      key: "name",
      header: "Tên combo",
      cell: (c) => (
        <div>
          <p className="font-medium text-ink">{c.name}</p>
          <p className="text-xs text-ink-muted">
            {c.components.map((comp) => `${comp.product_name} ×${comp.qty}`).join(", ")}
          </p>
        </div>
      ),
    },
    {
      key: "price",
      header: "Giá bán",
      align: "right",
      cell: (c) => (
        <div>
          {c.compare_at_price != null && c.compare_at_price > c.price && (
            <del className="mr-1.5 text-xs text-ink-muted">{formatVnd(c.compare_at_price)}</del>
          )}
          <span className="font-semibold">{formatVnd(c.price)}</span>
        </div>
      ),
    },
    {
      key: "stock",
      header: "Tồn khả dụng",
      align: "right",
      cell: (c) => (
        <span className={c.available_qty > 0 ? "font-medium text-ink" : "font-medium text-danger"}>
          {c.available_qty}
        </span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (c) => <StatusBadge status={c.status} />,
    },
    {
      key: "actions",
      header: "",
      cell: (c) => (
        <div
          className="flex flex-wrap gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setSelected(c)}
            className="rounded-full border border-forest px-3 py-1 text-xs text-forest hover:bg-forest/8"
          >
            Sửa
          </button>
          <button
            type="button"
            onClick={() => void toggleComboStatus(c)}
            className={`rounded-full border px-3 py-1 text-xs ${
              c.status === "active"
                ? "border-line text-ink-muted hover:border-honey hover:text-honey"
                : "border-forest text-forest hover:bg-forest/8"
            }`}
          >
            {c.status === "active" ? "Ẩn" : "Hiện"}
          </button>
          <Link
            href={`/p/${c.slug}`}
            target="_blank"
            className="rounded-full px-3 py-1 text-xs text-moss hover:underline"
          >
            Xem
          </Link>
        </div>
      ),
    },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl text-forest">Combo</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Ghép các sản phẩm có sẵn thành gói combo ưu đãi. Tồn kho tự tính từ các thành phần.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/shop"
            className="rounded-full border border-line px-4 py-2 text-sm text-ink-muted hover:border-forest hover:text-forest"
          >
            ← Tổng quan Shop
          </Link>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep"
          >
            + Tạo combo
          </button>
        </div>
      </div>

      {error && <p className="mt-4 text-sm text-danger">{error}</p>}

      <div className="mt-6">
        <DataTable
          columns={columns}
          rows={combos}
          keyExtractor={(c) => c.id}
          onRowClick={setSelected}
          rowAriaLabel={(c) => `Sửa combo ${c.name}`}
          loading={loading}
          empty="Chưa có combo nào. Bấm + Tạo combo để bắt đầu."
        />
      </div>

      {creating && (
        <Drawer open onClose={() => setCreating(false)} title="Tạo combo" width="max-w-3xl">
          <ComboForm
            onSaved={async () => {
              setCreating(false);
              await load();
            }}
          />
        </Drawer>
      )}

      {selected && (
        <Drawer
          key={selected.id}
          open
          onClose={() => setSelected(null)}
          title={`Sửa: ${selected.name}`}
          width="max-w-3xl"
        >
          <ComboForm
            combo={selected}
            onSaved={async (updated) => {
              setSelected(updated);
              await load();
            }}
          />
        </Drawer>
      )}
    </div>
  );
}

function ComboForm({
  combo,
  onSaved,
}: {
  combo?: ComboAdminDto;
  onSaved: (saved: ComboAdminDto) => Promise<void> | void;
}) {
  const [name, setName] = useState(combo?.name ?? "");
  const [slug, setSlug] = useState(combo?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(Boolean(combo));
  const [description, setDescription] = useState(combo?.description ?? "");
  const [petType, setPetType] = useState<"dog" | "cat" | "both">(
    (combo?.pet_type as "dog" | "cat" | "both") ?? "both",
  );
  const [status, setStatus] = useState<"active" | "hidden" | "draft">(
    (combo?.status as "active" | "hidden" | "draft") ?? "active",
  );
  const [price, setPrice] = useState(combo ? String(combo.price) : "");
  const [compareAtPrice, setCompareAtPrice] = useState(
    combo?.compare_at_price != null ? String(combo.compare_at_price) : "",
  );
  const [components, setComponents] = useState<PickedComponent[]>(() =>
    (combo?.components ?? []).map((c) => ({
      component_variant_id: c.component_variant_id,
      product_name: c.product_name,
      variant_title: c.variant_title,
      sku: c.sku,
      unit_price: c.unit_price,
      available_qty: c.available_qty,
      qty: c.qty,
    })),
  );

  // Images state
  const [existingImages, setExistingImages] = useState<ProductImageUpdateIn[]>(() =>
    (combo?.images ?? []).map((img, idx) => ({
      r2_url: img.r2_url,
      storage_key: img.storage_key,
      alt_text: img.alt_text,
      variant_id: img.variant_id,
      sort_order: img.sort_order ?? idx,
    })),
  );
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);

  // Component picker search state
  const [searchQ, setSearchQ] = useState("");
  const [catalogProducts, setCatalogProducts] = useState<ProductDto[]>([]);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const qs = new URLSearchParams({ is_combo: "false", limit: "40" });
        if (searchQ.trim()) qs.set("q", searchQ.trim());
        const list = await api.adminListProducts(qs.toString());
        if (alive) setCatalogProducts(list.filter((p) => !p.is_combo));
      } catch {
        /* ignore */
      } finally {
        if (alive) setSearching(false);
      }
    }, 220);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [searchQ]);

  const retailSum = useMemo(
    () => components.reduce((sum, c) => sum + c.unit_price * c.qty, 0),
    [components],
  );

  function addVariantToCombo(product: ProductDto, variant: VariantDto) {
    setError("");
    setComponents((prev) => {
      const idx = prev.findIndex((item) => item.component_variant_id === variant.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: Math.min(99, next[idx].qty + 1) };
        return next;
      }
      return [
        ...prev,
        {
          component_variant_id: variant.id,
          product_name: product.name,
          variant_title: variant.title,
          sku: variant.sku,
          unit_price: variant.price,
          available_qty: variant.cached_available_qty,
          qty: 1,
        },
      ];
    });
  }

  function updateComponentQty(index: number, nextQty: number) {
    setComponents((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], qty: Math.max(1, Math.min(99, nextQty || 1)) };
      return copy;
    });
  }

  function moveComponent(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= components.length) return;
    setComponents((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function removeComponent(index: number) {
    setComponents((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleFileSelect(files: File[]) {
    if (!files.length) return;
    if (!combo) {
      setPendingFiles((prev) => [...prev, ...files].slice(0, 20));
      return;
    }
    setSaving(true);
    setError("");
    try {
      for (const file of files) {
        const uploaded = await api.adminUploadProductImage(combo.id, file);
        setExistingImages((prev) => [
          ...prev,
          {
            r2_url: uploaded.r2_url,
            storage_key: uploaded.storage_key,
            alt_text: uploaded.alt_text,
            variant_id: uploaded.variant_id,
            sort_order: prev.length,
          },
        ]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Tải ảnh thất bại.");
    } finally {
      setSaving(false);
    }
  }

  function moveExistingImage(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= existingImages.length) return;
    setExistingImages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy.map((img, i) => ({ ...img, sort_order: i }));
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!name.trim()) {
      setError("Vui lòng nhập tên combo.");
      return;
    }
    const resolvedSlug = slug.trim() || slugify(name);
    if (!resolvedSlug) {
      setError("Tên combo cần có chữ hoặc số để tạo đường dẫn.");
      return;
    }
    const priceRes = parseMoney(price, "giá combo");
    if (priceRes.error || !priceRes.value || priceRes.value <= 0) {
      setError(priceRes.error || "Giá combo phải lớn hơn 0.");
      return;
    }
    let compareVal: number | null = null;
    if (compareAtPrice.trim()) {
      const cmpRes = parseMoney(compareAtPrice, "giá gốc");
      const cmpErr = cmpRes.error ?? checkOriginalPrice(priceRes.value, cmpRes.value);
      if (cmpErr) {
        setError(cmpErr);
        return;
      }
      compareVal = cmpRes.value ?? null;
    }
    if (components.length === 0 || (components.length === 1 && components[0].qty < 2)) {
      setError("Combo cần ít nhất 2 sản phẩm thành phần hoặc 1 sản phẩm với số lượng từ 2 trở lên.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        slug: resolvedSlug,
        description: description.trim() || null,
        pet_type: petType,
        status,
        price: priceRes.value,
        compare_at_price: compareVal,
        components: components.map((c, idx) => ({
          component_variant_id: c.component_variant_id,
          qty: c.qty,
          sort_order: idx,
        })),
      };

      let saved: ComboAdminDto;
      if (!combo) {
        saved = await api.adminCreateCombo(payload);
        if (pendingFiles.length > 0) {
          for (const file of pendingFiles) {
            await api.adminUploadProductImage(saved.id, file);
          }
          saved = await api.adminGetCombo(saved.id);
        }
      } else {
        await api.adminUpdateProductImages(
          combo.id,
          existingImages.map((img, idx) => ({ ...img, sort_order: idx })),
        );
        saved = await api.adminUpdateCombo(combo.id, payload);
      }
      await onSaved(saved);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : "Lưu combo thất bại.");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <ValidatedForm onSubmit={submit} className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-ink-muted">Tên combo</span>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => {
              const v = e.target.value;
              setName(v);
              if (!slugEdited) setSlug(slugify(v));
            }}
            className="mt-1 block w-full rounded-sm border border-line bg-paper px-2.5 py-1.5"
          />
        </label>
        <label className="block text-sm">
          <span className="text-ink-muted">Đường dẫn (slug)</span>
          <input
            type="text"
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value);
              setSlugEdited(Boolean(e.target.value));
            }}
            className="mt-1 block w-full rounded-sm border border-line bg-paper px-2.5 py-1.5 font-mono text-xs"
          />
        </label>
        <label className="block text-sm">
          <span className="text-ink-muted">Giá bán combo (đ)</span>
          <input
            type="text"
            inputMode="numeric"
            required
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="VD: 120000"
            className="mt-1 block w-full rounded-sm border border-line bg-paper px-2.5 py-1.5"
          />
        </label>
        <label className="block text-sm">
          <span className="text-ink-muted">Giá gốc (đ, không bắt buộc)</span>
          <input
            type="text"
            inputMode="numeric"
            value={compareAtPrice}
            onChange={(e) => setCompareAtPrice(e.target.value)}
            placeholder={retailSum > 0 ? String(retailSum) : "Để trống nếu không giảm"}
            className="mt-1 block w-full rounded-sm border border-line bg-paper px-2.5 py-1.5"
          />
          <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span>Tổng giá lẻ: {formatVnd(retailSum)}</span>
            {retailSum > 0 && compareAtPrice !== String(retailSum) && (
              <button
                type="button"
                onClick={() => setCompareAtPrice(String(retailSum))}
                className="text-forest underline"
              >
                Lấy tổng giá lẻ
              </button>
            )}
          </span>
        </label>
        <label className="block text-sm">
          <span className="text-ink-muted">Loại thú</span>
          <select
            value={petType}
            onChange={(e) => setPetType(e.target.value as typeof petType)}
            className="mt-1 block w-full rounded-sm border border-line bg-paper px-2.5 py-1.5"
          >
            <option value="both">Chó & mèo</option>
            <option value="dog">Chó</option>
            <option value="cat">Mèo</option>
          </select>
        </label>
        <label className="block text-sm">
          <span className="text-ink-muted">Trạng thái</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            className="mt-1 block w-full rounded-sm border border-line bg-paper px-2.5 py-1.5"
          >
            <option value="active">Hiện (Đang bán)</option>
            <option value="hidden">Ẩn</option>
            <option value="draft">Nháp</option>
          </select>
        </label>
        <label className="block text-sm sm:col-span-2">
          <span className="text-ink-muted">Mô tả</span>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="mt-1 block w-full rounded-sm border border-line bg-paper px-2.5 py-1.5"
          />
        </label>
      </div>

      {/* Thành phần combo */}
      <div className="rounded-lg border border-line bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-medium text-ink">Thành phần trong combo</h3>
          <span className="text-xs text-ink-muted">
            Tổng giá lẻ: <strong>{formatVnd(retailSum)}</strong>
          </span>
        </div>

        {components.length === 0 ? (
          <p className="text-xs text-ink-muted">
            Chưa có sản phẩm nào. Tìm và bấm chọn phân loại bên dưới (tối thiểu 2 sản phẩm hoặc 1 sản phẩm số lượng ≥ 2).
          </p>
        ) : (
          <ul className="divide-y divide-line rounded-sm border border-line bg-paper">
            {components.map((c, idx) => (
              <li
                key={c.component_variant_id}
                className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-ink">{c.product_name}</p>
                  <p className="text-xs text-ink-muted">
                    {c.variant_title} · {c.sku} · {formatVnd(c.unit_price)} · Tồn: {c.available_qty}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1 text-xs text-ink-muted">
                    SL
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={c.qty}
                      onChange={(e) => updateComponentQty(idx, Number(e.target.value))}
                      className="w-14 rounded-sm border border-line bg-surface px-1.5 py-1 text-center text-sm text-ink"
                    />
                  </label>
                  <button
                    type="button"
                    aria-label="Chuyển lên"
                    disabled={idx === 0}
                    onClick={() => moveComponent(idx, -1)}
                    className="rounded border border-line px-2 py-0.5 text-xs disabled:opacity-30"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="Chuyển xuống"
                    disabled={idx === components.length - 1}
                    onClick={() => moveComponent(idx, 1)}
                    className="rounded border border-line px-2 py-0.5 text-xs disabled:opacity-30"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => removeComponent(idx)}
                    className="text-xs text-danger hover:underline"
                  >
                    Xoá
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <div className="pt-2">
          <label className="block text-xs text-ink-muted">
            Tìm sản phẩm lẻ để thêm vào combo
            <input
              type="search"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Nhập tên hoặc mã SKU sản phẩm…"
              className="mt-1 block w-full rounded-sm border border-line bg-paper px-2.5 py-1.5 text-sm text-ink"
            />
          </label>
          <div className="mt-2 max-h-52 overflow-y-auto divide-y divide-line rounded-sm border border-line bg-paper text-sm">
            {searching ? (
              <p className="p-3 text-xs text-ink-muted">Đang tìm sản phẩm…</p>
            ) : catalogProducts.length === 0 ? (
              <p className="p-3 text-xs text-ink-muted">Không tìm thấy sản phẩm lẻ phù hợp.</p>
            ) : (
              catalogProducts.map((prod) => (
                <div key={prod.id} className="px-3 py-2">
                  <p className="text-xs font-medium text-ink">
                    {prod.name}
                    {prod.requires_print_text && (
                      <span className="ml-1.5 rounded bg-forest/10 px-1.5 py-0.5 text-[10px] text-forest">
                        Có nội dung in
                      </span>
                    )}
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {prod.variants
                      .filter((v) => v.is_active)
                      .map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => addVariantToCombo(prod, v)}
                          className="rounded-full border border-forest/40 bg-surface px-2.5 py-1 text-xs text-forest hover:bg-forest hover:text-white"
                        >
                          + {v.title} · {formatVnd(v.price)} (Tồn {v.cached_available_qty})
                        </button>
                      ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Hình ảnh combo */}
      <div className="rounded-lg border border-line bg-surface p-4 space-y-3">
        <h3 className="font-medium text-ink">Hình ảnh combo</h3>
        <input
          type="file"
          aria-label="Tải ảnh combo"
          accept="image/jpeg,image/png,image/webp"
          multiple
          disabled={saving}
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            void handleFileSelect(files);
          }}
          className="text-sm"
        />

        {existingImages.length > 0 && (
          <ul className="space-y-2">
            {existingImages.map((img, idx) => (
              <li
                key={`${img.storage_key ?? img.r2_url}-${idx}`}
                className="flex items-center justify-between gap-3 rounded-sm border border-line bg-paper p-2 text-sm"
              >
                <div className="flex items-center gap-3">
                  <img src={img.r2_url} alt="" className="h-12 w-12 rounded object-cover" />
                  <span className="truncate text-xs text-ink-muted max-w-xs">{img.r2_url}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveExistingImage(idx, -1)}
                    className="rounded border border-line px-2 py-0.5 text-xs disabled:opacity-30"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={idx === existingImages.length - 1}
                    onClick={() => moveExistingImage(idx, 1)}
                    className="rounded border border-line px-2 py-0.5 text-xs disabled:opacity-30"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setExistingImages((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-xs text-danger hover:underline"
                  >
                    Xoá
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {pendingFiles.length > 0 && (
          <ul className="space-y-1 text-xs text-ink-muted">
            {pendingFiles.map((f, idx) => (
              <li key={`${f.name}-${idx}`} className="flex items-center justify-between">
                <span>Sẽ tải lên sau khi tạo: {f.name}</span>
                <button
                  type="button"
                  onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-danger hover:underline"
                >
                  Bỏ
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}

      <button
        type="submit"
        disabled={saving}
        className="w-full rounded-full bg-forest px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-deep disabled:opacity-50"
      >
        {saving ? "Đang lưu…" : combo ? "Lưu combo" : "Tạo combo"}
      </button>
    </ValidatedForm>
  );
}
