"use client";
import { DeleteRecordButton } from "@/components/admin/DeleteRecordButton";
import { ValidatedForm } from "@/components/ValidatedForm";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ProductVideoEditor } from "@/components/admin/ProductVideoEditor";
import { ProductDescription, VIDEO_MARKER } from "@/components/ProductDescription";
import Link from "next/link";
import {
  api,
  ApiError,
  type CategoryDto,
  type ProductDto,
  type ProductImageOut,
  type ProductImageUpdateIn,
  type ProductUpdateIn,
  type VariantCreateIn,
  type VariantDto,
  type VariantCreateIn as VariantCreateInType,
} from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Drawer } from "@/components/admin/Drawer";
import { FilterBar, FilterField } from "@/components/admin/FilterBar";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { CategoryCreateForm } from "@/components/admin/CategoryCreateForm";
import { slugify } from "@/lib/slugify";
import { checkOriginalPrice, fieldMessages, parseGrams, parseMoney } from "@/lib/form-errors";

const PET_OPTIONS = [
  { value: "both", label: "Chó & mèo" },
  { value: "dog", label: "Chó" },
  { value: "cat", label: "Mèo" },
];

export default function AdminProductsPage() {
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [selected, setSelected] = useState<ProductDto | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      qs.set("limit", "200");
      qs.set("is_combo", "false");
      if (statusFilter) qs.set("status", statusFilter);
      if (categoryFilter) qs.set("category_id", categoryFilter);
      if (q.trim()) qs.set("q", q.trim());
      const [prods, cats] = await Promise.all([
        api.adminListProducts(qs.toString()),
        api.adminListCategories(),
      ]);
      setProducts(prods);
      setCategories(cats);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được sản phẩm");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter, q]);

  useEffect(() => {
    void load();
  }, [load]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.id, c.name);
    return map;
  }, [categories]);

  async function setProductStatus(id: string, next: "active" | "hidden" | "draft") {
    try {
      await api.updateProduct(id, { status: next });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cập nhật thất bại");
    }
  }

  const columns: Column<ProductDto>[] = [
    { key: "delete", header: "", cell: (p) => <DeleteRecordButton kind="products" id={p.id} onDeleted={load} /> },
    {
      key: "image",
      header: "",
      width: "w-16",
      cell: (p) => {
        const src = p.images?.[0]?.r2_url;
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
      header: "Sản phẩm",
      cell: (p) => (
        <div>
          <p className="font-medium">{p.name}</p>

        </div>
      ),
    },
    {
      key: "category",
      header: "Danh mục",
      cell: (p) => categoryMap.get(p.category_id) ?? "—",
    },
    {
      key: "price",
      header: "Giá",
      cell: (p) => {
        const prices = p.variants.filter((v) => v.is_active).map((v) => v.price);
        if (!prices.length) return "—";
        const min = Math.min(...prices);
        const max = Math.max(...prices);
        return min === max ? formatVnd(min) : `${formatVnd(min)} - ${formatVnd(max)}`;
      },
    },
    {
      key: "stock",
      header: "Tồn",
      align: "right",
      cell: (p) => p.variants.reduce((sum, v) => sum + (v.cached_available_qty ?? 0), 0),
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (p) => <StatusBadge status={p.status} />,
    },
    {
      key: "actions",
      header: "",
      cell: (p) => (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelected(p)}
            className="rounded-full border border-forest px-3 py-1 text-xs text-forest hover:bg-forest/8"
          >
            Sửa
          </button>
          {p.status !== "active" ? (
            <button
              type="button"
              onClick={() => void setProductStatus(p.id, "active")}
              className="rounded-full border border-forest px-3 py-1 text-xs text-forest hover:bg-forest/8"
            >
              Hiện
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void setProductStatus(p.id, "hidden")}
              className="rounded-full border border-line px-3 py-1 text-xs text-ink-muted hover:border-honey hover:text-honey"
            >
              Ẩn
            </button>
          )}
          <Link
            href={`/p/${p.slug}`}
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
          <h1 className="font-display text-3xl text-forest">Sản phẩm</h1>
          <p className="mt-1 text-sm text-ink-muted">Tạo danh mục, thêm sản phẩm, rồi hoàn thiện hình ảnh và tồn kho.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/admin/categories" className="rounded-full border border-forest px-4 py-2 text-sm font-medium text-forest hover:bg-forest/5">Quản lý danh mục</Link>
          <button type="button" onClick={() => setCreating(true)} className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep">+ Thêm sản phẩm</button>
        </div>
      </div>

      <FilterBar>
        <FilterField label="Tìm kiếm">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => void load()}
            onKeyDown={(e) => e.key === "Enter" && void load()}
            placeholder="Tên, tên trong đường dẫn hoặc mã hàng"
            className="w-56 rounded-sm border border-line bg-paper px-2 py-1.5"
          />
        </FilterField>
        <FilterField label="Danh mục">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-sm border border-line bg-paper px-2 py-1.5"
          >
            <option value="">Tất cả</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField label="Trạng thái">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-sm border border-line bg-paper px-2 py-1.5"
          >
            <option value="">Tất cả</option>
            <option value="active">Hiện</option>
            <option value="hidden">Ẩn</option>
            <option value="draft">Nháp</option>
          </select>
        </FilterField>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-full border border-forest px-4 py-1.5 text-sm text-forest hover:bg-forest/8"
        >
          Làm mới
        </button>
      </FilterBar>

      {error && <p className="mt-4 text-sm text-danger">{error}</p>}

      <div className="mt-4"><DataTable columns={columns} rows={products} keyExtractor={(p) => p.id} onRowClick={setSelected} rowAriaLabel={(p) => `Mở chi tiết sản phẩm ${p.name}`} loading={loading} empty={q || statusFilter || categoryFilter ? "Không có sản phẩm phù hợp với bộ lọc." : categories.length ? "Chưa có sản phẩm. Bấm Thêm sản phẩm để tạo mới." : "Hãy tạo danh mục trước, rồi thêm sản phẩm."} /></div>

      {creating && <Drawer open onClose={() => setCreating(false)} title="Thêm sản phẩm" width="max-w-2xl">
        <CreateProductForm categories={categories} onCategoryCreated={load} onCreated={(product) => { setCreating(false); setSelected(product); void load(); }} />
      </Drawer>}

      {selected && (
        <ProductEditDrawer
          key={selected.id}
          product={selected}
          categories={categories}
          onClose={() => setSelected(null)}
          onSaved={load}
        />
      )}
    </div>
  );
}

function CreateProductForm({
  categories,
  onCategoryCreated,
  onCreated,
}: {
  categories: CategoryDto[];
  onCategoryCreated: () => Promise<void>;
  onCreated: (product: ProductDto) => void;
}) {
  const [categoryId, setCategoryId] = useState("");
  const [showCategoryForm, setShowCategoryForm] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [brand, setBrand] = useState("");
  const [petType, setPetType] = useState<"dog" | "cat" | "both">("both");
  const [status, setStatus] = useState<"draft" | "active" | "hidden">("draft");
  const [shortDesc, setShortDesc] = useState("");
  const [sku, setSku] = useState("");
  const [variantTitle, setVariantTitle] = useState("Mặc định");
  const [unit, setUnit] = useState("cái");
  const [price, setPrice] = useState("");
  const [originalPrice, setOriginalPrice] = useState("");
  const [weight, setWeight] = useState("");
  const [requiresPrintText, setRequiresPrintText] = useState(false);
  const [printTextMaxLength, setPrintTextMaxLength] = useState("30");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const edit = (key: string, setter: (value: string) => void) => (value: string) => {
    setter(value);
    setFieldErr(current => current[key] ? { ...current, [key]: "" } : current);
  };
  const activeCategories = categories;
  const selectedCategoryId = activeCategories.some((category) => category.id === categoryId)
    ? categoryId : activeCategories[0]?.id ?? "";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const problems: Record<string, string> = {};
    const labels: Record<string, string> = { category: "Danh mục", name: "Tên sản phẩm", slug: "Tên trong đường dẫn", unit: "Đơn vị", price: "Giá bán", originalPrice: "Giá gốc", weight: "Cân nặng (g)" };
    if (!selectedCategoryId) problems.category = "Hãy tạo danh mục trước khi thêm sản phẩm.";
    if (!name.trim()) problems.name = "Vui lòng nhập tên sản phẩm.";
    else if (!slug.trim() && !slugify(name)) problems.slug = "Tên sản phẩm cần có chữ hoặc số để tạo đường dẫn.";
    if (!unit.trim()) problems.unit = "Hãy nhập đơn vị bán và nhập kho (ví dụ: cái, túi, kg).";
    const priceResult = parseMoney(price, "giá bán");
    if (priceResult.error) problems.price = priceResult.error;
    let originalResult: { value?: number; error?: string } = {};
    if (originalPrice.trim()) {
      originalResult = parseMoney(originalPrice, "giá gốc");
      problems.originalPrice = originalResult.error ?? checkOriginalPrice(priceResult.value, originalResult.value) ?? "";
    }
    const weightResult = parseGrams(weight);
    if (weightResult.error) problems.weight = weightResult.error;
    const parsedMaxLen = Number(printTextMaxLength);
    if (
      requiresPrintText &&
      (!/^\d+$/.test(printTextMaxLength.trim()) ||
        !Number.isInteger(parsedMaxLen) ||
        parsedMaxLen < 1 ||
        parsedMaxLen > 100)
    ) {
      problems.printMax = "Số ký tự tối đa phải từ 1 đến 100.";
    }
    const bad = Object.keys(problems).filter(key => problems[key]);
    setFieldErr(problems);
    if (bad.length) {
      setError(`Có ${bad.length} mục cần sửa: ${bad.map(key => labels[key] ?? "Số ký tự tối đa").join(", ")}. Xem chữ đỏ dưới từng ô.`);
      return;
    }
    setSaving(true);
    try {
      const product = await api.createProduct({
        category_id: selectedCategoryId,
        name: name.trim(),
        slug: slug.trim() || slugify(name),
        brand: brand.trim() || null,
        pet_type: petType,
        status,
        short_description: shortDesc.trim() || null,
        has_expiry: false,
        requires_print_text: requiresPrintText,
        print_text_max_length: requiresPrintText ? parsedMaxLen : 30,
        variants: [
          {
            sku: sku.trim() || `SKU-${Date.now()}`,
            title: variantTitle.trim() || "Mặc định",
            options: { unit: unit.trim() },
            price: priceResult.value!,
            compare_at_price: originalPrice.trim() ? originalResult.value! : null,
            weight_grams: weightResult.value!,
            is_active: true,
          },
        ],
      });
      setName("");
      setSlug("");
      setBrand("");
      setShortDesc("");
      setSku("");
      setUnit("cái");
      setPrice("");
      setOriginalPrice("");
      setWeight("");
      setRequiresPrintText(false);
      setPrintTextMaxLength("30");
      onCreated(product);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors.length) {
        const byField = fieldMessages(err.fieldErrors);
        const map: Record<string, string> = { category_id: "category", name: "name", slug: "slug", brand: "brand", sku: "sku", title: "variantTitle", price: "price", compare_at_price: "originalPrice", weight_grams: "weight" };
        setFieldErr(Object.fromEntries(Object.entries(map).filter(([api]) => byField[api]).map(([api, key]) => [key, byField[api]])));
      }
      if (err instanceof ApiError && err.status === 409) {
        // Duplicate name / SKU: point at the matching input.
        if (/mã hàng/i.test(err.message)) setFieldErr({ sku: err.message });
        else if (/tồn tại/i.test(err.message)) setFieldErr({ name: err.message, slug: err.message });
      }
      setError(err instanceof Error ? err.message : "Tạo sản phẩm thất bại");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <p className="text-sm text-ink-muted">Sản phẩm mới lưu ở bản nháp. Sau khi tạo, thêm ảnh và kiểm tra tồn kho trước khi cho hiển thị.</p>
      <button type="button" onClick={() => setShowCategoryForm(value => !value)} className="mt-3 text-left text-sm font-medium text-forest underline underline-offset-2">{showCategoryForm ? "Đóng tạo danh mục" : "+ Tạo danh mục mới"}</button>
      {showCategoryForm && <div className="mt-3 rounded-lg border border-line bg-paper p-3"><CategoryCreateForm sortOrder={Math.max(-1, ...categories.map(c => c.sort_order)) + 1} onCreated={async category => { await onCategoryCreated(); setCategoryId(category.id); setShowCategoryForm(false); }} /></div>}
      <ValidatedForm onSubmit={submit}>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm sm:col-span-2">
          <span className="text-ink-muted">Danh mục</span>
          <select
            value={selectedCategoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            required
            className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5"
          >
            {!activeCategories.length && <option value="">Chưa có danh mục</option>}
            {activeCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <Field
          label="Tên sản phẩm"
          value={name}
          error={fieldErr.name}
          onChange={edit("name", (v) => {
            setName(v);
            if (!slugEdited) setSlug(slugify(v));
          })}
          required
        />
        <Field label="Tên trong đường dẫn" value={slug} error={fieldErr.slug} onChange={edit("slug", value => { setSlug(value); setSlugEdited(Boolean(value)); })} />
        <Field label="Thương hiệu" value={brand} error={fieldErr.brand} onChange={edit("brand", setBrand)} />
        <label className="text-sm">
          <span className="text-ink-muted">Loại thú</span>
          <select
            value={petType}
            onChange={(e) => setPetType(e.target.value as typeof petType)}
            className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5"
          >
            {PET_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="text-ink-muted">Trạng thái</span>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as typeof status)}
            className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5"
          >
            <option value="draft">Nháp</option>
            <option value="active">Hiện</option>
            <option value="hidden">Ẩn</option>
          </select>
        </label>
        <div className="sm:col-span-2"><Field label="Mô tả ngắn" value={shortDesc} onChange={setShortDesc} /></div>
        <Field label="Mã hàng" value={sku} error={fieldErr.sku} onChange={edit("sku", setSku)} />
        <Field label="Tên biến thể" value={variantTitle} error={fieldErr.variantTitle} onChange={edit("variantTitle", setVariantTitle)} />
        <UnitField value={unit} onChange={edit("unit", setUnit)} error={fieldErr.unit} />
        <Field label="Giá bán hiện tại (đ)" value={price} error={fieldErr.price} onChange={edit("price", setPrice)} inputMode="numeric" required />
        <Field label="Giá gốc (đ, không bắt buộc)" value={originalPrice} error={fieldErr.originalPrice} onChange={edit("originalPrice", setOriginalPrice)} inputMode="numeric" />
        <p className="text-xs text-ink-muted sm:col-span-2">Ví dụ: giá gốc 100.000đ, giá bán 80.000đ sẽ hiện giảm 20%. Xóa giá gốc để bỏ nhãn giảm.</p>
        <Field label="Cân nặng (g)" value={weight} error={fieldErr.weight} hint="Nhập theo gam, ví dụ 3,8 kg = 3800" onChange={edit("weight", setWeight)} inputMode="numeric" required />
        <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={requiresPrintText}
              onChange={(e) => setRequiresPrintText(e.target.checked)}
            />
            <span>Cần nhập nội dung in</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-ink-muted">Số ký tự tối đa</span>
            <input
              type="number"
              min={1}
              max={100}
              disabled={!requiresPrintText}
              value={printTextMaxLength}
              onChange={(e) => {
                setPrintTextMaxLength(e.target.value);
                if (fieldErr.printMax) setFieldErr((c) => ({ ...c, printMax: "" }));
              }}
              className="w-20 rounded-sm border border-line bg-paper px-2 py-1 text-center disabled:opacity-50"
            />
          </label>
          {fieldErr.printMax && (
            <span className="w-full text-xs text-danger">{fieldErr.printMax}</span>
          )}
        </div>
      </div>
      {error && <p className="mt-3 text-sm text-danger">{error}</p>}
      <button
        type="submit"
        disabled={saving}
        className="mt-4 w-full rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
      >
        {saving ? "Đang lưu…" : "Tạo sản phẩm"}
      </button>
      </ValidatedForm>
    </div>
  );
}

function ProductEditDrawer({
  product,
  categories,
  onClose,
  onSaved,
}: {
  product: ProductDto;
  categories: CategoryDto[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tab, setTab] = useState<"info" | "variants" | "images">("info");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [infoErr, setInfoErr] = useState<Record<string, string>>({});

  // info fields
  const [name, setName] = useState(product.name);
  const [slug, setSlug] = useState(product.slug);
  const [brand, setBrand] = useState(product.brand ?? "");
  const [petType, setPetType] = useState<"dog" | "cat" | "both">(
    product.pet_type as "dog" | "cat" | "both",
  );
  const [status, setStatus] = useState<"draft" | "active" | "hidden">(
    product.status as "draft" | "active" | "hidden",
  );
  const [categoryId, setCategoryId] = useState(product.category_id);
  const [shortDesc, setShortDesc] = useState(product.short_description ?? "");
  const [description, setDescription] = useState(product.description ?? "");
  const [requiresPrintText, setRequiresPrintText] = useState(Boolean(product.requires_print_text));
  const [printTextMaxLength, setPrintTextMaxLength] = useState(
    String(product.print_text_max_length ?? 30),
  );
  const [videoUrl, setVideoUrl] = useState(product.video_url ?? null);
  const [videoBusy, setVideoBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);

  function insertVideo() {
    if (description.includes(VIDEO_MARKER)) return;
    const position = descriptionRef.current?.selectionStart ?? description.length;
    setDescription(description.slice(0, position) + "\n" + VIDEO_MARKER + "\n" + description.slice(position));
    descriptionRef.current?.focus();
  }


  async function saveInfo(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!name.trim() || !slug.trim()) {
      setInfoErr({ ...(!name.trim() ? { name: "Vui lòng nhập tên sản phẩm." } : {}), ...(!slug.trim() ? { slug: "Vui lòng nhập tên trong đường dẫn." } : {}) });
      setError(`Có mục cần sửa: ${[!name.trim() && "Tên", !slug.trim() && "Tên trong đường dẫn"].filter(Boolean).join(", ")}.`);
      return;
    }
    const parsedMaxLen = Number(printTextMaxLength);
    if (
      requiresPrintText &&
      (!/^\d+$/.test(printTextMaxLength.trim()) ||
        !Number.isInteger(parsedMaxLen) ||
        parsedMaxLen < 1 ||
        parsedMaxLen > 100)
    ) {
      setInfoErr({ printMax: "Số ký tự tối đa phải từ 1 đến 100." });
      setError("Số ký tự tối đa phải từ 1 đến 100.");
      return;
    }
    setInfoErr({});
    setSaving(true);
    const safeMaxLen =
      Number.isInteger(parsedMaxLen) && parsedMaxLen >= 1 && parsedMaxLen <= 100
        ? parsedMaxLen
        : 30;
    const body: ProductUpdateIn = {
      name: name.trim(),
      slug: slug.trim(),
      brand: brand.trim() || null,
      pet_type: petType,
      status,
      category_id: categoryId,
      short_description: shortDesc.trim() || null,
      description: description.trim() || null,
      requires_print_text: requiresPrintText,
      print_text_max_length: safeMaxLen,
    };
    try {
      await api.updateProduct(product.id, body);
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        const byField = fieldMessages(err.fieldErrors);
        setInfoErr({
          ...(byField.name ? { name: byField.name } : {}), ...(byField.slug ? { slug: byField.slug } : {}),
          ...(byField.brand ? { brand: byField.brand } : {}), ...(byField.short_description ? { short: byField.short_description } : {}),
          ...(err.status === 409 ? { name: err.message, slug: err.message } : {}),
        });
      }
      setError(err instanceof Error ? err.message : "Lưu thất bại");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer open onClose={onClose} title={product.name} width="max-w-3xl">
      <div className="mb-4 border-b border-line">
        <div className="flex gap-4 text-sm">
          {[
            { key: "info", label: "Thông tin" },
            { key: "variants", label: "Biến thể" },
            { key: "images", label: "Hình ảnh" },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              disabled={videoBusy}
              onClick={() => setTab(t.key as typeof tab)}
              className={`border-b-2 px-1 py-2 transition ${
                tab === t.key
                  ? "border-forest font-medium text-forest"
                  : "border-transparent text-ink-muted hover:text-forest"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="mb-4 text-sm text-danger">{error}</p>}

      {tab === "info" && (
        <ValidatedForm onSubmit={saveInfo} className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm sm:col-span-2">
            <span className="text-ink-muted">Danh mục</span>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <Field label="Tên" value={name} error={infoErr.name} onChange={setName} required />
          <Field label="Tên trong đường dẫn" value={slug} error={infoErr.slug} onChange={setSlug} required />
          <Field label="Thương hiệu" value={brand} error={infoErr.brand} onChange={setBrand} />
          <label className="text-sm">
            <span className="text-ink-muted">Loại thú</span>
            <select
              value={petType}
              onChange={(e) => setPetType(e.target.value as typeof petType)}
              className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5"
            >
              {PET_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="text-ink-muted">Trạng thái</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5"
            >
              <option value="active">Hiện</option>
              <option value="draft">Nháp</option>
              <option value="hidden">Ẩn</option>
            </select>
          </label>
          <div className="sm:col-span-2">
            <Field label="Mô tả ngắn" value={shortDesc} error={infoErr.short} onChange={setShortDesc} />
          </div>
          <div className="flex flex-wrap items-center gap-4 sm:col-span-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={requiresPrintText}
                onChange={(e) => setRequiresPrintText(e.target.checked)}
              />
              <span>Cần nhập nội dung in</span>
            </label>
            <label className="flex items-center gap-2 text-sm">
              <span className="text-ink-muted">Số ký tự tối đa</span>
              <input
                type="number"
                min={1}
                max={100}
                disabled={!requiresPrintText}
                value={printTextMaxLength}
                onChange={(e) => {
                  setPrintTextMaxLength(e.target.value);
                  if (infoErr.printMax) setInfoErr((c) => ({ ...c, printMax: "" }));
                }}
                className="w-20 rounded-sm border border-line bg-paper px-2 py-1 text-center disabled:opacity-50"
              />
            </label>
            {infoErr.printMax && (
              <span className="w-full text-xs text-danger">{infoErr.printMax}</span>
            )}
          </div>
          <div className="sm:col-span-2">
            <label className="block text-sm">
              <span className="text-ink-muted">Mô tả chi tiết</span>
              <textarea
                ref={descriptionRef}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={5}
                className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5"
              />
            </label>
            <div className="mt-3">
              <ProductVideoEditor productId={product.id} title={name} videoUrl={videoUrl}
                onChange={url => { setVideoUrl(url); onSaved(); }} onBusy={setVideoBusy}
                onInsert={insertVideo} inserted={description.includes(VIDEO_MARKER)} />
            </div>
            <button type="button" onClick={() => setPreview(value => !value)} className="mt-3 text-forest underline">{preview ? "Đóng xem trước" : "Xem trước mô tả"}</button>
            {preview && <div className="mt-3 rounded-lg border border-line p-4"><ProductDescription description={description} videoUrl={videoUrl} title={name} /></div>}
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={saving || videoBusy}
              className="rounded-full bg-forest px-5 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
            >
              {saving ? "Đang lưu…" : "Lưu thông tin"}
            </button>
          </div>
        </ValidatedForm>
      )}

      {tab === "variants" && (
        <VariantsPanel product={product} onSaved={onSaved} />
      )}

      {tab === "images" && <ImagesPanel product={product} onSaved={onSaved} />}
    </Drawer>
  );
}

function VariantsPanel({ product, onSaved }: { product: ProductDto; onSaved: () => void }) {
  const [variants, setVariants] = useState<VariantDto[]>(product.variants);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [vErr, setVErr] = useState<Record<string, string>>({});
  const [priceText, setPriceText] = useState("0");
  const [originalText, setOriginalText] = useState("");
  const [weightText, setWeightText] = useState("500");
  const [newVariant, setNewVariant] = useState<Partial<VariantCreateInType>>({
    sku: "",
    title: "",
    options: { unit: "cái" },
    price: 0,
    weight_grams: 500,
    is_active: true,
  });

  async function updateVariant(v: VariantDto) {
    setError("");
    if (!Number.isInteger(v.price) || v.price < 0) { setError("Giá bán phải là số nguyên (đồng), không âm."); return; }
    if (v.compare_at_price != null && !Number.isInteger(v.compare_at_price)) { setError("Giá gốc phải là số nguyên (đồng), hoặc để trống nếu không giảm giá."); return; }
    const originalProblem = checkOriginalPrice(v.price, v.compare_at_price);
    if (originalProblem) { setError(originalProblem); return; }
    setSaving(true);
    try {
      const saved = await api.updateVariant(v.id, {
        sku: v.sku,
        title: v.title,
        options: { ...v.options, unit: v.options?.unit?.trim() || "cái" },
        price: v.price,
        compare_at_price: v.compare_at_price ?? null,
        weight_grams: v.weight_grams,
        is_active: v.is_active,
      });
      setVariants(current => current.map(item => item.id === saved.id ? saved : item));
      setEditingId(null);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Cập nhật thất bại");
    } finally {
      setSaving(false);
    }
  }

  async function createVariant(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const problems: Record<string, string> = {};
    const priceResult = parseMoney(priceText, "giá bán");
    if (priceResult.error) problems.price = priceResult.error;
    let originalValue: number | null = null;
    if (originalText.trim()) {
      const result = parseMoney(originalText, "giá gốc");
      problems.original = result.error ?? checkOriginalPrice(priceResult.value, result.value) ?? "";
      originalValue = result.value ?? null;
    }
    const weightResult = parseGrams(weightText);
    if (weightResult.error) problems.weight = weightResult.error;
    const bad = Object.entries(problems).filter(([, message]) => message);
    setVErr(problems);
    if (bad.length) {
      const names: Record<string, string> = { price: "Giá bán", original: "Giá gốc", weight: "Cân nặng (g)" };
      setError(`Có ${bad.length} mục cần sửa: ${bad.map(([key]) => names[key]).join(", ")}. Xem chữ đỏ dưới từng ô.`);
      return;
    }
    setSaving(true);
    try {
      const created = await api.createVariant(product.id, {
        sku: newVariant.sku ?? `SKU-${Date.now()}`,
        title: newVariant.title ?? "Mới",
        options: { ...newVariant.options, unit: newVariant.options?.unit?.trim() || "cái" },
        price: priceResult.value!,
        compare_at_price: originalValue,
        weight_grams: weightResult.value!,
        is_active: true,
      });
      setVariants(current => [...current, created]);
      setNewVariant({ sku: "", title: "", options: { unit: "cái" }, price: 0, weight_grams: 500, is_active: true });
      setPriceText("0"); setOriginalText(""); setWeightText("500"); setVErr({});
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        const byField = fieldMessages(err.fieldErrors);
        setVErr({
          ...(byField.price ? { price: byField.price } : {}), ...(byField.compare_at_price ? { original: byField.compare_at_price } : {}),
          ...(byField.weight_grams ? { weight: byField.weight_grams } : {}),
          ...(byField.sku ? { sku: byField.sku } : {}), ...(byField.title ? { title: byField.title } : {}),
          ...(err.status === 409 && /mã hàng/i.test(err.message) ? { sku: err.message } : {}),
        });
      }
      setError(err instanceof Error ? err.message : "Tạo thất bại");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="overflow-x-auto rounded-sm border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-forest/5">
            <tr>
              <th className="px-3 py-2 text-ink-muted">Mã hàng</th>
              <th className="px-3 py-2 text-ink-muted">Tên</th>
              <th className="px-3 py-2 text-ink-muted">Đơn vị</th>
              <th className="px-3 py-2 text-ink-muted">Giá</th>
              <th className="px-3 py-2 text-ink-muted">Tồn</th>
              <th className="px-3 py-2 text-ink-muted">Active</th>
              <th className="px-3 py-2 text-ink-muted"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {variants.map((v) =>
              editingId === v.id ? (
                <VariantEditRow
                  key={v.id}
                  value={v}
                  onSave={(updated) => void updateVariant(updated)}
                  onCancel={() => setEditingId(null)}
                  saving={saving}
                />
              ) : (
                <tr key={v.id}>
                  <td className="px-3 py-2 font-mono">{v.sku}</td>
                  <td className="px-3 py-2">{v.title}</td>
                  <td className="px-3 py-2">{v.options?.unit || "cái"}</td>
                  <td className="px-3 py-2">{v.compare_at_price != null && v.compare_at_price > v.price && <del className="mr-2 text-xs text-ink-muted">{formatVnd(v.compare_at_price)}</del>}<span className="font-semibold">{formatVnd(v.price)}</span></td>
                  <td className="px-3 py-2">{v.cached_available_qty} {v.options?.unit || "cái"}</td>
                  <td className="px-3 py-2">
                    <StatusBadge status={v.is_active ? "active" : "hidden"} />
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(v.id)}
                      className="text-xs text-forest hover:underline"
                    >
                      Sửa
                    </button>
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>

      <ValidatedForm onSubmit={createVariant} className="rounded-sm border border-line bg-surface p-4">
        <h3 className="font-medium">Thêm biến thể</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field
            label="Mã hàng"
            value={newVariant.sku ?? ""}
            error={vErr.sku}
            onChange={(s) => setNewVariant((v) => ({ ...v, sku: s }))}
            required
          />
          <Field
            label="Tên"
            value={newVariant.title ?? ""}
            error={vErr.title}
            onChange={(s) => setNewVariant((v) => ({ ...v, title: s }))}
            required
          />
          <UnitField value={newVariant.options?.unit ?? "cái"} onChange={(unit) => setNewVariant((v) => ({ ...v, options: { ...v.options, unit } }))} />
          <Field
            label="Giá bán hiện tại (đ)"
            value={priceText}
            error={vErr.price}
            onChange={s => { setPriceText(s); setVErr(c => ({ ...c, price: "" })); }}
            inputMode="numeric"
            required
          />
          <Field label="Giá gốc (đ, không bắt buộc)" inputMode="numeric" value={originalText} error={vErr.original} onChange={s => { setOriginalText(s); setVErr(c => ({ ...c, original: "" })); }} />
          <p className="text-xs text-ink-muted sm:col-span-2">Giá gốc cao hơn giá bán sẽ hiển thị giảm giá. Để trống giá gốc nếu không giảm.</p>
          <Field
            label="Cân nặng (g)"
            value={weightText}
            error={vErr.weight}
            hint="Nhập theo gam, ví dụ 3,8 kg = 3800"
            onChange={s => { setWeightText(s); setVErr(c => ({ ...c, weight: "" })); }}
            inputMode="numeric"
            required
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="mt-3 rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
        >
          {saving ? "Đang lưu…" : "Thêm biến thể"}
        </button>
      </ValidatedForm>
    </div>
  );
}

function VariantEditRow({
  value,
  onSave,
  onCancel,
  saving,
}: {
  value: VariantDto;
  onSave: (v: VariantDto) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [v, setV] = useState(value);
  return (
    <tr>
      <td className="px-3 py-2">
        <input
          value={v.sku}
          onChange={(e) => setV({ ...v, sku: e.target.value })}
          className="w-full rounded-sm border border-line bg-paper px-2 py-1"
        />
      </td>
      <td className="px-3 py-2">
        <input
          value={v.title}
          onChange={(e) => setV({ ...v, title: e.target.value })}
          className="w-full rounded-sm border border-line bg-paper px-2 py-1"
        />
      </td>
      <td className="px-3 py-2"><input value={v.options?.unit ?? "cái"} onChange={(e) => setV({ ...v, options: { ...v.options, unit: e.target.value } })} className="w-20 rounded-sm border border-line bg-paper px-2 py-1" aria-label="Đơn vị" /></td>
      <td className="px-3 py-2">
        <input
          type="number"
          aria-label="Giá bán hiện tại"
          min={0}
          step={1}
          value={v.price}
          onChange={(e) => setV({ ...v, price: Number(e.target.value) })}
          className="w-24 rounded-sm border border-line bg-paper px-2 py-1"
        />
        <label className="mt-2 block text-xs text-ink-muted">Giá gốc (đ)
          <input type="number" aria-label="Giá gốc" min={0} step={1} placeholder="Không giảm" value={v.compare_at_price ?? ""} onChange={e => setV({...v, compare_at_price: e.target.value.trim() ? Number(e.target.value) : null})} className="mt-1 block w-28 rounded-sm border border-line bg-paper px-2 py-1" />
        </label>
      </td>
      <td className="px-3 py-2 text-ink-muted">{v.cached_available_qty} {v.options?.unit || "cái"}</td>
      <td className="px-3 py-2">
        <input
          type="checkbox"
          checked={v.is_active}
          onChange={(e) => setV({ ...v, is_active: e.target.checked })}
        />
      </td>
      <td className="px-3 py-2">
        <div className="flex gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => onSave(v)}
            className="text-xs text-forest hover:underline disabled:opacity-50"
          >
            Lưu
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="text-xs text-ink-muted hover:underline"
          >
            Huỷ
          </button>
        </div>
      </td>
    </tr>
  );
}

function ImagesPanel({ product, onSaved }: { product: ProductDto; onSaved: () => void }) {
  const [images, setImages] = useState<ProductImageUpdateIn[]>(
    (product.images ?? []).map((img, idx) => ({
      r2_url: img.r2_url,
      storage_key: img.storage_key,
      alt_text: img.alt_text,
      variant_id: img.variant_id,
      sort_order: img.sort_order ?? idx,
    })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api.adminUpdateProductImages(
        product.id,
        images
          .map((img, idx) => ({
            ...img,
            sort_order: img.sort_order ?? idx,
          }))
          .filter((img) => img.r2_url.trim()),
      );
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lưu hình thất bại");
    } finally {
      setSaving(false);
    }
  }

  function updateImage(idx: number, patch: Partial<ProductImageUpdateIn>) {
    const next = [...images];
    next[idx] = { ...next[idx], ...patch };
    setImages(next);
  }

  function removeImage(idx: number) {
    setImages(images.filter((_, i) => i !== idx));
  }

  return (
    <ValidatedForm onSubmit={save} className="space-y-4">
      <p className="text-sm text-ink-muted">
        Tải JPEG, PNG hoặc WebP, tối đa 5 MB mỗi ảnh. Ảnh tải lên được lưu ngay; dùng Lưu hình ảnh để cập nhật thứ tự và xóa.
      </p>
      <input type="file" aria-label="Tải ảnh sản phẩm" accept="image/jpeg,image/png,image/webp" multiple disabled={saving}
        onChange={async (event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          setSaving(true); setError("");
          try {
            for (const file of files) {
              const uploaded = await api.adminUploadProductImage(product.id, file);
              setImages(previous => [...previous, { ...uploaded }]);
            }
          } catch (err) { setError(err instanceof Error ? err.message : "Tải ảnh thất bại"); }
          finally { setSaving(false); }
        }} />
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="space-y-3">
        {images.map((img, idx) => (
          <div
            key={idx}
            className="flex items-start gap-3 rounded-sm border border-line bg-surface p-3"
          >
            {img.r2_url && (
              <img src={img.r2_url} alt="" className="h-16 w-16 rounded-sm object-cover" />
            )}
            <div className="grid flex-1 gap-2 sm:grid-cols-2">
              <input
                value={img.r2_url}
                readOnly
                aria-label="Đường dẫn ảnh"
                placeholder="https://..."
                className="rounded-sm border border-line bg-paper px-2 py-1.5 text-sm"
              />
              <input
                value={img.alt_text ?? ""}
                onChange={(e) => updateImage(idx, { alt_text: e.target.value })}
                placeholder="Alt text"
                className="rounded-sm border border-line bg-paper px-2 py-1.5 text-sm"
              />
              <input
                type="number"
                value={img.sort_order ?? idx}
                onChange={(e) =>
                  updateImage(idx, { sort_order: Number(e.target.value) })
                }
                placeholder="Thứ tự"
                className="rounded-sm border border-line bg-paper px-2 py-1.5 text-sm"
              />
            </div>
            <button
              type="button"
              onClick={() => removeImage(idx)}
              className="text-sm text-danger hover:underline"
            >
              Xoá
            </button>
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-full bg-forest px-4 py-1.5 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
        >
          {saving ? "Đang lưu…" : "Lưu hình ảnh"}
        </button>
      </div>
    </ValidatedForm>
  );
}

function UnitField({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  return <label className="block text-sm">
    <span className="text-ink-muted">Đơn vị bán / nhập kho</span>
    <input value={value} onChange={event => onChange(event.target.value)} list="product-units" required maxLength={30} placeholder="cái, chiếc, túi, tải, kg…" className={`mt-1 block w-full rounded-sm border bg-paper px-2 py-1.5 outline-none focus:border-moss ${error ? "border-danger" : "border-line"}`} />
    {error && <span data-field-error className="mt-1 block text-xs text-danger">{error}</span>}
    <datalist id="product-units">{["cái", "chiếc", "túi", "tải", "kg", "g", "hộp", "chai", "gói", "bộ"].map(unit => <option key={unit} value={unit} />)}</datalist>
  </label>;
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  required,
  error,
  hint,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  inputMode?: "numeric" | "decimal" | "text";
}) {
  return (
    <label className="block text-sm">
      <span className="text-ink-muted">{label}</span>
      <input
        type={type}
        inputMode={inputMode}
        value={value}
        required={required}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={`mt-1 block w-full rounded-sm border bg-paper px-2 py-1.5 outline-none focus:border-moss ${error ? "border-danger" : "border-line"}`}
      />
      {error ? <span data-field-error className="mt-1 block text-xs text-danger">{error}</span>
        : hint ? <span className="mt-1 block text-xs text-ink-muted">{hint}</span> : null}
    </label>
  );
}
