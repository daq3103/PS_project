"use client";
import { DeleteRecordButton } from "@/components/admin/DeleteRecordButton";
import { useConfirm } from "@/components/admin/ConfirmDialog";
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
  type WarehouseSkuOut,
} from "@/lib/api-client";
import { formatVnd } from "@/lib/format";
import { DataTable, type Column } from "@/components/admin/DataTable";
import { Drawer } from "@/components/admin/Drawer";
import { FilterBar, FilterField } from "@/components/admin/FilterBar";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { CategoryCreateForm } from "@/components/admin/CategoryCreateForm";
import { slugify } from "@/lib/slugify";
import { checkOriginalPrice, fieldMessages, parseMoney } from "@/lib/form-errors";
import {
  getProductDisplayPreset,
  isDefaultVariantTitle,
} from "@/lib/product-display";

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
      setSelected((prev) => (prev ? prods.find((p) => p.id === prev.id) ?? prev : null));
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
      cell: (p) => {
        const activeTitles = p.variants
          .filter((v) => v.is_active && !isDefaultVariantTitle(v.title))
          .map((v) => v.title);
        return (
          <div>
            <p className="font-medium">{p.name}</p>
            {activeTitles.length > 0 && (
              <p className="mt-0.5 text-xs text-ink-muted">
                {activeTitles.length} phân loại: {activeTitles.slice(0, 3).join(", ")}
                {activeTitles.length > 3 ? ` +${activeTitles.length - 3}` : ""}
              </p>
            )}
          </div>
        );
      },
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
  const [brand, setBrand] = useState("");
  const [shortDesc, setShortDesc] = useState("");
  const [variantTitle, setVariantTitle] = useState("Mặc định");
  const [selectorLabel, setSelectorLabel] = useState("");
  const [price, setPrice] = useState("");
  const [originalPrice, setOriginalPrice] = useState("");
  const [featured, setFeatured] = useState(false);
  const [requiresPrintText, setRequiresPrintText] = useState(false);
  const [printTextMaxLength, setPrintTextMaxLength] = useState("30");
  const [showMore, setShowMore] = useState(false);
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
  const selectedCategory = activeCategories.find((category) => category.id === selectedCategoryId);
  const displayPreset = useMemo(
    () =>
      getProductDisplayPreset({
        categorySlug: selectedCategory?.slug,
        categoryName: selectedCategory?.name,
        productName: name,
      }),
    [selectedCategory?.slug, selectedCategory?.name, name],
  );
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const problems: Record<string, string> = {};
    const labels: Record<string, string> = { category: "Danh mục", name: "Tên sản phẩm", price: "Giá bán", originalPrice: "Giá gốc" };
    if (!selectedCategoryId) problems.category = "Hãy tạo danh mục trước khi thêm sản phẩm.";
    if (!name.trim()) problems.name = "Vui lòng nhập tên sản phẩm.";
    else if (!slugify(name)) problems.name = "Tên sản phẩm cần có chữ hoặc số để tạo đường dẫn.";
    const priceResult = parseMoney(price, "giá bán");
    if (priceResult.error) problems.price = priceResult.error;
    let originalResult: { value?: number; error?: string } = {};
    if (originalPrice.trim()) {
      originalResult = parseMoney(originalPrice, "giá gốc");
      problems.originalPrice = originalResult.error ?? checkOriginalPrice(priceResult.value, originalResult.value) ?? "";
    }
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
      if (bad.some(key => ["brand", "originalPrice", "printMax"].includes(key))) {
        setShowMore(true);
      }
      setError(`Có ${bad.length} mục cần sửa: ${bad.map(key => labels[key] ?? "Số ký tự tối đa").join(", ")}. Xem chữ đỏ dưới từng ô.`);
      return;
    }
    setSaving(true);
    try {
      const product = await api.createProduct({
        category_id: selectedCategoryId,
        name: name.trim(),
        slug: slugify(name),
        brand: brand.trim() || null,
        pet_type: "both",
        status: "active",
        short_description: shortDesc.trim() || null,
        has_expiry: false,
        attributes: { home_featured: featured },
        requires_print_text: requiresPrintText,
        print_text_max_length: requiresPrintText ? parsedMaxLen : 30,
        variants: [
          {
            sku: `SKU-${Date.now()}`,
            title: variantTitle.trim() || "Mặc định",
            options: {
              unit: "cái",
              ...(selectorLabel.trim() ? { selector_label: selectorLabel.trim() } : {}),
            },
            price: priceResult.value!,
            compare_at_price: originalPrice.trim() ? originalResult.value! : null,
            weight_grams: 500,
            is_active: true,
          },
        ],
      });
      setName("");
      setBrand("");
      setShortDesc("");
      setVariantTitle("Mặc định");
      setSelectorLabel("");
      setPrice("");
      setOriginalPrice("");
      setFeatured(false);
      setRequiresPrintText(false);
      setPrintTextMaxLength("30");
      setShowMore(false);
      onCreated(product);
    } catch (err) {
      if (err instanceof ApiError && err.fieldErrors.length) {
        const byField = fieldMessages(err.fieldErrors);
        const map: Record<string, string> = { category_id: "category", name: "name", slug: "name", brand: "brand", title: "variantTitle", price: "price", compare_at_price: "originalPrice" };
        const mapped = Object.fromEntries(Object.entries(map).filter(([api]) => byField[api]).map(([api, key]) => [key, byField[api]]));
        setFieldErr(mapped);
        if (Object.keys(mapped).some(key => ["brand", "originalPrice"].includes(key))) {
          setShowMore(true);
        }
      }
      if (err instanceof ApiError && err.status === 409) {
        if (/tồn tại/i.test(err.message)) {
          setFieldErr({ name: err.message });
        }
      }
      setError(err instanceof Error ? err.message : "Tạo sản phẩm thất bại");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={() => setShowCategoryForm(value => !value)} className="text-left text-sm font-medium text-forest underline underline-offset-2">{showCategoryForm ? "Đóng tạo danh mục" : "+ Tạo danh mục mới"}</button>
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
        <div className="sm:col-span-2">
          <Field
            label="Tên sản phẩm"
            value={name}
            error={fieldErr.name}
            onChange={edit("name", setName)}
            required
          />
        </div>
        <div className="sm:col-span-2">
          <Field label="Giá bán hiện tại (đ)" value={price} error={fieldErr.price} onChange={edit("price", setPrice)} inputMode="numeric" required />
        </div>
        <div className="sm:col-span-2">
          <Field
            label="Tên phân loại (khối lượng / size / màu)"
            value={variantTitle}
            placeholder={displayPreset.titlePlaceholder}
            error={fieldErr.variantTitle}
            onChange={edit("variantTitle", setVariantTitle)}
          />
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {displayPreset.quickVariants.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => edit("variantTitle", setVariantTitle)(sample)}
                className="rounded-full border border-line bg-paper px-2 py-0.5 text-xs text-ink-muted hover:border-forest hover:text-forest"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-line pt-3 sm:col-span-2">
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="text-sm font-medium text-forest hover:underline"
          >
            {showMore ? "Ẩn tuỳ chọn thêm ▴" : "Tuỳ chọn thêm (thương hiệu, giá gốc, in chữ…) ▾"}
          </button>
        </div>

        <FeaturedCheckbox checked={featured} onChange={setFeatured} />
        {showMore && (
          <>
            <Field label="Thương hiệu" value={brand} error={fieldErr.brand} onChange={edit("brand", setBrand)} />
            <Field label="Giá gốc (đ)" value={originalPrice} error={fieldErr.originalPrice} onChange={edit("originalPrice", setOriginalPrice)} inputMode="numeric" />
            <Field
              label="Nhãn chọn trên trang bán (tuỳ chọn)"
              value={selectorLabel}
              placeholder={`Mặc định: ${displayPreset.selectorLabel}`}
              onChange={setSelectorLabel}
            />
            <div className="sm:col-span-2"><Field label="Mô tả ngắn" value={shortDesc} onChange={setShortDesc} /></div>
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
          </>
        )}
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
  const [tab, setTab] = useState<"info" | "variants">("info");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [infoErr, setInfoErr] = useState<Record<string, string>>({});

  // info fields
  const [name, setName] = useState(product.name);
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
  const [featured, setFeatured] = useState(product.attributes?.home_featured === true);
  const [requiresPrintText, setRequiresPrintText] = useState(Boolean(product.requires_print_text));
  const [printTextMaxLength, setPrintTextMaxLength] = useState(
    String(product.print_text_max_length ?? 30),
  );
  const [videoUrl, setVideoUrl] = useState(product.video_url ?? null);
  const [galleryVideoUrl, setGalleryVideoUrl] = useState(product.gallery_video_url ?? null);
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
    if (!name.trim()) {
      setInfoErr({ name: "Vui lòng nhập tên sản phẩm." });
      setError("Vui lòng nhập tên sản phẩm.");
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
      brand: brand.trim() || null,
      pet_type: petType,
      status,
      category_id: categoryId,
      short_description: shortDesc.trim() || null,
      description: description.trim() || null,
      attributes: { ...product.attributes, home_featured: featured },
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
          ...(byField.name ? { name: byField.name } : {}),
          ...(!byField.name && byField.slug ? { name: byField.slug } : {}),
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
            { key: "variants", label: `Phân loại & Hình ảnh (${product.variants.length})` },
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
          <FeaturedCheckbox checked={featured} onChange={setFeatured} />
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
            {preview && <div className="mt-3 rounded-lg border border-line p-4"><ProductDescription description={description} videoUrl={videoUrl} title={name} collapsible={false} /></div>}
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
        <div className="space-y-6">
          <VariantsPanel
            product={product}
            category={categories.find((c) => c.id === categoryId) ?? categories.find((c) => c.id === product.category_id)}
            onSaved={onSaved}
          />
          <div className="border-t border-line pt-5">
            <ImagesPanel
              product={product}
              galleryVideoUrl={galleryVideoUrl}
              onGalleryVideoChange={(url) => {
                setGalleryVideoUrl(url);
                onSaved();
              }}
              onVideoBusy={setVideoBusy}
              onSaved={onSaved}
            />
          </div>
        </div>
      )}
    </Drawer>
  );
}

function buildVariantThumbMap(images?: ProductImageOut[]): Record<string, string> {
  const map: Record<string, string> = {};
  const sorted = [...(images ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  for (const img of sorted) {
    if (img.variant_id && !map[img.variant_id]) {
      map[img.variant_id] = img.r2_url;
    }
  }
  return map;
}

function buildAutoSku(product: ProductDto, variants: VariantDto[], title: string): string {
  const first = variants[0];
  let prefix = "";
  if (first?.sku?.trim()) {
    const firstSku = first.sku.trim().toUpperCase();
    const firstTitleSlug = slugify(first.title ?? "").toUpperCase();
    if (
      firstTitleSlug &&
      firstSku.endsWith(`-${firstTitleSlug}`) &&
      firstSku.length > firstTitleSlug.length + 1
    ) {
      prefix = firstSku.slice(0, -(firstTitleSlug.length + 1));
    } else {
      prefix = firstSku;
    }
  } else {
    prefix = slugify(product.slug || product.name).toUpperCase().slice(0, 20) || "SP";
  }

  const titleSlug = slugify(title).toUpperCase().slice(0, 24);
  const base = (titleSlug ? `${prefix}-${titleSlug}` : prefix).slice(0, 90);
  const used = new Set(variants.map((v) => v.sku.trim().toUpperCase()));
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

function VariantsPanel({
  product,
  category,
  onSaved,
}: {
  product: ProductDto;
  category?: CategoryDto;
  onSaved: () => void;
}) {
  const displayPreset = useMemo(
    () =>
      getProductDisplayPreset({
        categorySlug: category?.slug,
        categoryName: category?.name,
        productName: product.name,
        productSlug: product.slug,
      }),
    [category?.slug, category?.name, product.name, product.slug],
  );
  const [variants, setVariants] = useState<VariantDto[]>(product.variants);
  const [variantThumbs, setVariantThumbs] = useState<Record<string, string>>(() =>
    buildVariantThumbMap(product.images),
  );
  const [uploadingVariantId, setUploadingVariantId] = useState<string | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [archivedVariants, setArchivedVariants] = useState<VariantDto[]>([]);
  const [warehouseSkus, setWarehouseSkus] = useState<WarehouseSkuOut[]>([]);
  const [linkedSkuId, setLinkedSkuId] = useState("");
  const { confirm, dialog } = useConfirm();

  useEffect(() => {
    setVariants(product.variants);
  }, [product.variants]);

  useEffect(() => {
    setVariantThumbs(buildVariantThumbMap(product.images));
  }, [product.images]);

  const refreshUnlinkedSkus = useCallback(() => {
    api
      .adminListWarehouseSkus({ unlinked: true })
      .then(setWarehouseSkus)
      .catch(() => setWarehouseSkus([]));
  }, []);

  const loadArchivedVariants = useCallback(() => {
    api
      .listArchivedVariants(product.id)
      .then(setArchivedVariants)
      .catch(() => setArchivedVariants([]));
  }, [product.id]);

  useEffect(() => {
    refreshUnlinkedSkus();
  }, [refreshUnlinkedSkus]);

  useEffect(() => {
    loadArchivedVariants();
  }, [loadArchivedVariants]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [vErr, setVErr] = useState<Record<string, string>>({});

  const baseVariant = variants[0];
  const defaultPrice = baseVariant ? String(baseVariant.price) : "0";
  const defaultOriginal =
    baseVariant?.compare_at_price != null ? String(baseVariant.compare_at_price) : "";
  const defaultSelectorLabel = baseVariant?.options?.selector_label?.trim() || "";

  const [priceText, setPriceText] = useState(defaultPrice);
  const [originalText, setOriginalText] = useState(defaultOriginal);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [newVariant, setNewVariant] = useState<Partial<VariantCreateInType>>({
    sku: "",
    title: "",
    options: {
      unit: "cái",
      ...(defaultSelectorLabel ? { selector_label: defaultSelectorLabel } : {}),
    },
    price: baseVariant?.price ?? 0,
    weight_grams: 500,
    is_active: true,
  });

  async function uploadVariantPhoto(variantId: string, file: File) {
    setError("");
    setUploadingVariantId(variantId);
    try {
      const uploaded = await api.adminUploadProductImage(product.id, file, variantId);
      setVariantThumbs((prev) => ({ ...prev, [variantId]: uploaded.r2_url }));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tải ảnh mẫu thất bại");
    } finally {
      setUploadingVariantId(null);
    }
  }

  async function moveVariant(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= variants.length || saving) return;
    setError("");
    const previous = variants;
    const next = [...variants];
    [next[index], next[target]] = [next[target], next[index]];
    setVariants(next);
    setSaving(true);
    try {
      const saved = await api.reorderVariants(
        product.id,
        next.map((item) => item.id),
      );
      setVariants(saved);
      onSaved();
    } catch (err) {
      setVariants(previous);
      setError(err instanceof Error ? err.message : "Đổi thứ tự thất bại");
    } finally {
      setSaving(false);
    }
  }

  async function updateVariant(v: VariantDto) {
    setError("");
    if (!Number.isInteger(v.price) || v.price < 0) { setError("Giá bán phải là số nguyên (đồng), không âm."); return; }
    if (v.compare_at_price != null && !Number.isInteger(v.compare_at_price)) { setError("Giá gốc phải là số nguyên (đồng), hoặc để trống nếu không giảm giá."); return; }
    const originalProblem = checkOriginalPrice(v.price, v.compare_at_price);
    if (originalProblem) { setError(originalProblem); return; }
    setSaving(true);
    try {
      const nextOptions: Record<string, string> = {
        ...v.options,
        unit: v.options?.unit?.trim() || "cái",
      };
      if (nextOptions.selector_label !== undefined && !nextOptions.selector_label.trim()) {
        delete nextOptions.selector_label;
      }
      const saved = await api.updateVariant(v.id, {
        sku: v.sku,
        title: v.title,
        options: nextOptions,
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
    const cleanedTitle = (newVariant.title ?? "").trim();
    if (!cleanedTitle) {
      problems.title = "Vui lòng nhập tên phân loại.";
    }
    const priceResult = parseMoney(priceText, "giá bán");
    if (priceResult.error) problems.price = priceResult.error;
    let originalValue: number | null = null;
    if (originalText.trim()) {
      const result = parseMoney(originalText, "giá gốc");
      problems.original = result.error ?? checkOriginalPrice(priceResult.value, result.value) ?? "";
      originalValue = result.value ?? null;
    }
    const bad = Object.entries(problems).filter(([, message]) => message);
    setVErr(problems);
    if (bad.length) {
      if (problems.original) {
        setShowAdvanced(true);
      }
      const names: Record<string, string> = {
        title: "Tên phân loại",
        price: "Giá bán",
        original: "Giá gốc",
      };
      setError(`Có ${bad.length} mục cần sửa: ${bad.map(([key]) => names[key] ?? key).join(", ")}. Xem chữ đỏ dưới từng ô.`);
      return;
    }
    setSaving(true);
    try {
      const cleanedSelector = newVariant.options?.selector_label?.trim();
      const linkedSkuCode = linkedSkuId ? warehouseSkus.find((s) => s.id === linkedSkuId)?.sku : undefined;
      const finalSku = linkedSkuCode || buildAutoSku(product, variants, cleanedTitle);
      const created = await api.createVariant(product.id, {
        sku: finalSku,
        title: cleanedTitle,
        options: {
          unit: "cái",
          ...(cleanedSelector ? { selector_label: cleanedSelector } : {}),
        },
        price: priceResult.value!,
        compare_at_price: originalValue,
        weight_grams: 500,
        is_active: true,
        warehouse_sku_id: linkedSkuId || undefined,
      });
      if (pendingPhoto) {
        try {
          const uploaded = await api.adminUploadProductImage(
            product.id,
            pendingPhoto,
            created.id,
          );
          setVariantThumbs((prev) => ({ ...prev, [created.id]: uploaded.r2_url }));
          setPendingPhoto(null);
        } catch (uploadErr) {
          setError(
            `Đã tạo phân loại "${created.title}", nhưng tải ảnh mẫu thất bại: ${
              uploadErr instanceof Error ? uploadErr.message : "Lỗi không xác định"
            }`,
          );
        }
      }
      const nextVariants = [...variants, created];
      const nextBase = nextVariants[0];
      const nextSelector = nextBase.options?.selector_label?.trim() || "";
      setVariants(nextVariants);
      setNewVariant({
        sku: "",
        title: "",
        options: {
          unit: "cái",
          ...(nextSelector ? { selector_label: nextSelector } : {}),
        },
        price: nextBase.price,
        weight_grams: 500,
        is_active: true,
      });
      setWarehouseSkus((list) => list.filter((s) => s.id !== linkedSkuId));
      setLinkedSkuId("");
      setPriceText(String(nextBase.price));
      setOriginalText(
        nextBase.compare_at_price != null ? String(nextBase.compare_at_price) : "",
      );
      setVErr({});
      onSaved();
    } catch (err) {
      if (err instanceof ApiError) {
        const byField = fieldMessages(err.fieldErrors);
        const nextErrs = {
          ...(byField.price ? { price: byField.price } : {}),
          ...(byField.compare_at_price ? { original: byField.compare_at_price } : {}),
          ...(byField.title ? { title: byField.title } : {}),
        };
        setVErr(nextErrs);
        if (nextErrs.original) {
          setShowAdvanced(true);
        }
      }
      setError(err instanceof Error ? err.message : "Tạo thất bại");
    } finally {
      setSaving(false);
    }
  }

  async function deleteVariant(v: VariantDto) {
    if (variants.length <= 1) return;
    const ok = await confirm({
      title: `Xóa phân loại "${v.title}"`,
      message:
        "Nếu phân loại chưa có đơn hàng hay lô kho, hệ thống sẽ xóa hẳn (kèm SKU kho trống nếu có). Nếu đã phát sinh dữ liệu đơn hoặc kho, phân loại sẽ chuyển vào mục Đã xóa để có thể khôi phục.",
      confirmText: "Xóa",
      variant: "danger",
    });
    if (!ok) return;
    setError("");
    setDeletingId(v.id);
    try {
      const res = await api.deleteVariant(v.id);
      setVariants((cur) => cur.filter((item) => item.id !== v.id));
      setVariantThumbs((prev) => {
        if (!(v.id in prev)) return prev;
        const next = { ...prev };
        delete next[v.id];
        return next;
      });
      refreshUnlinkedSkus();
      if (res.mode === "soft") {
        loadArchivedVariants();
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xóa phân loại");
    } finally {
      setDeletingId(null);
    }
  }

  async function restoreVariant(v: VariantDto) {
    setError("");
    setRestoringId(v.id);
    try {
      const restored = await api.restoreVariant(v.id);
      setVariants((cur) =>
        [...cur, restored].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)),
      );
      setArchivedVariants((cur) => cur.filter((item) => item.id !== v.id));
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể khôi phục phân loại");
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <div className="space-y-4">
      {dialog}
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="overflow-x-auto rounded-sm border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-forest/5">
            <tr>
              {variants.length > 1 && <th className="px-3 py-2 text-ink-muted">Thứ tự</th>}
              <th className="px-3 py-2 text-ink-muted">Ảnh mẫu</th>
              <th className="px-3 py-2 text-ink-muted">Phân loại</th>
              <th className="px-3 py-2 text-ink-muted">Giá</th>
              <th className="px-3 py-2 text-ink-muted">Tồn</th>
              <th className="px-3 py-2 text-ink-muted">Active</th>
              <th className="px-3 py-2 text-ink-muted"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {variants.map((v, idx) =>
              editingId === v.id ? (
                <VariantEditRow
                  key={v.id}
                  value={v}
                  showOrderCol={variants.length > 1}
                  rowNumber={idx + 1}
                  thumbUrl={variantThumbs[v.id]}
                  onSave={(updated) => void updateVariant(updated)}
                  onCancel={() => setEditingId(null)}
                  saving={saving}
                />
              ) : (() => {
                const thumbUrl = variantThumbs[v.id];
                const isUploadingThumb = uploadingVariantId === v.id;
                return (
                  <tr key={v.id}>
                    {variants.length > 1 && (
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <span className="w-5 text-xs font-medium text-ink-muted">#{idx + 1}</span>
                          <button
                            type="button"
                            disabled={idx === 0 || saving || editingId !== null}
                            onClick={() => void moveVariant(idx, -1)}
                            aria-label={`Đưa ${v.title} lên`}
                            title="Đưa lên"
                            className="rounded border border-line px-1.5 py-0.5 text-xs text-ink hover:border-forest hover:text-forest disabled:opacity-35"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={idx === variants.length - 1 || saving || editingId !== null}
                            onClick={() => void moveVariant(idx, 1)}
                            aria-label={`Đưa ${v.title} xuống`}
                            title="Đưa xuống"
                            className="rounded border border-line px-1.5 py-0.5 text-xs text-ink hover:border-forest hover:text-forest disabled:opacity-35"
                          >
                            ↓
                          </button>
                        </div>
                      </td>
                    )}
                    <td className="px-3 py-2">
                      <label
                        title={thumbUrl ? "Bấm để thêm ảnh mẫu mới" : "Bấm để tải ảnh mẫu"}
                        className={`group relative inline-flex cursor-pointer items-center justify-center ${
                          isUploadingThumb || saving ? "pointer-events-none opacity-50" : ""
                        }`}
                      >
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={isUploadingThumb || saving}
                          aria-label={`Tải ảnh mẫu cho ${v.title}`}
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (file) void uploadVariantPhoto(v.id, file);
                          }}
                        />
                        {isUploadingThumb ? (
                          <span className="flex h-10 w-10 items-center justify-center rounded border border-line bg-paper text-[10px] text-ink-muted">
                            …
                          </span>
                        ) : thumbUrl ? (
                          <span className="relative block h-10 w-10 overflow-hidden rounded border border-line">
                            <img src={thumbUrl} alt="" className="h-full w-full object-cover" />
                            <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-[10px] font-medium text-white opacity-0 transition group-hover:opacity-100">
                              Đổi
                            </span>
                          </span>
                        ) : (
                          <span className="flex h-10 w-12 items-center justify-center rounded border border-dashed border-line bg-paper text-[11px] font-medium text-ink-muted transition hover:border-forest hover:text-forest">
                            + Ảnh
                          </span>
                        )}
                      </label>
                    </td>
                    <td className="px-3 py-2">
                      {v.title}
                      {!v.warehouse_sku_id && (
                        <span
                          title="Phân loại này chưa gán SKU kho — tồn kho không tự chạy. Gán ở form thêm phân loại hoặc trang Kho."
                          className="ml-2 inline-block rounded-full border border-honey/30 bg-honey/10 px-2 py-0.5 font-sans text-[10px] font-medium text-honey"
                        >
                          Chưa gán kho
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">{v.compare_at_price != null && v.compare_at_price > v.price && <del className="mr-2 text-xs text-ink-muted">{formatVnd(v.compare_at_price)}</del>}<span className="font-semibold">{formatVnd(v.price)}</span></td>
                    <td className="px-3 py-2">{v.cached_available_qty}</td>
                    <td className="px-3 py-2">
                      <StatusBadge status={v.is_active ? "active" : "hidden"} />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={saving || deletingId !== null}
                          onClick={() => setEditingId(v.id)}
                          className="text-xs text-forest hover:underline disabled:opacity-40"
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          disabled={
                            saving ||
                            deletingId !== null ||
                            editingId !== null ||
                            variants.length <= 1
                          }
                          title={
                            variants.length <= 1
                              ? "Không thể xóa phân loại cuối cùng của sản phẩm"
                              : "Xóa phân loại"
                          }
                          onClick={() => void deleteVariant(v)}
                          className="text-xs text-danger hover:underline disabled:opacity-40"
                        >
                          {deletingId === v.id ? "Đang xóa…" : "Xóa"}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })(),
            )}
          </tbody>
        </table>
      </div>
      {variants.length > 1 && (
        <p className="text-xs text-ink-muted">
          Dùng nút ↑ ↓ để đổi thứ tự hiển thị. Mẫu đứng vị trí #1 sẽ được chọn mặc định khi khách mở trang sản phẩm.
        </p>
      )}

      {archivedVariants.length > 0 && (
        <div className="rounded-sm border border-line bg-paper p-3 space-y-2">
          <p className="text-xs font-medium text-ink-muted">
            Phân loại đã xóa ({archivedVariants.length})
          </p>
          <ul className="divide-y divide-line">
            {archivedVariants.map((av) => (
              <li
                key={av.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <div>
                  <span className="font-medium text-ink">{av.title}</span>
                  <span className="ml-2 text-xs text-ink-muted">
                    {formatVnd(av.price)} · Tồn {av.cached_available_qty}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={restoringId === av.id}
                  onClick={() => void restoreVariant(av)}
                  className="rounded-full border border-forest/40 px-3 py-1 text-xs font-medium text-forest hover:bg-forest/8 disabled:opacity-50"
                >
                  {restoringId === av.id ? "Đang khôi phục…" : "Khôi phục"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ValidatedForm onSubmit={createVariant} className="rounded-sm border border-line bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-medium">Thêm phân loại mới</h3>
          {baseVariant && (
            <span className="text-xs text-ink-muted">
              Chỉ cần nhập tên — giá tự lấy theo &ldquo;{baseVariant.title}&rdquo;.
            </span>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Field
              label="Tên phân loại (màu, size, vị...)"
              value={newVariant.title ?? ""}
              placeholder={displayPreset.titlePlaceholder}
              error={vErr.title}
              onChange={(s) => {
                setNewVariant((v) => ({ ...v, title: s }));
                if (vErr.title) setVErr((c) => ({ ...c, title: "" }));
              }}
              required
            />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {displayPreset.quickVariants.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setNewVariant((v) => ({ ...v, title: sample }));
                    if (vErr.title) setVErr((c) => ({ ...c, title: "" }));
                  }}
                  className="rounded-full border border-line bg-paper px-2 py-0.5 text-xs text-ink-muted hover:border-forest hover:text-forest"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
          <Field
            label="Giá bán hiện tại (đ)"
            value={priceText}
            error={vErr.price}
            onChange={(s) => { setPriceText(s); setVErr((c) => ({ ...c, price: "" })); }}
            inputMode="numeric"
            required
          />
        </div>

        {warehouseSkus.length > 0 && (
          <div className="rounded-md border border-forest/25 bg-forest/5 px-3 py-2.5">
            <label className="block text-sm">
              <span className="font-medium text-forest">Gán SKU đã nhập kho (tuỳ chọn)</span>
              <select
                value={linkedSkuId}
                onChange={(e) => {
                  const id = e.target.value;
                  setLinkedSkuId(id);
                  const picked = warehouseSkus.find((s) => s.id === id);
                  if (picked && !newVariant.title?.trim()) {
                    setNewVariant((v) => ({ ...v, title: picked.name }));
                  }
                }}
                className="mt-1 block w-full rounded-sm border border-line bg-paper px-2 py-1.5"
              >
                <option value="">Tự tạo &amp; liên kết SKU kho mới (mặc định)</option>
                {warehouseSkus.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.sku} · {s.name} — tồn {s.on_hand} {s.unit}
                  </option>
                ))}
              </select>
            </label>
            <p className="mt-1 text-xs text-ink-muted">
              Mặc định hệ thống tự tạo và liên kết SKU kho cùng mã hàng. Chỉ chọn ở đây nếu bạn muốn gắn vào một SKU đã nhập kho trước đó.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-sm border border-line bg-paper px-3 py-1.5 text-ink hover:border-forest hover:text-forest">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={saving}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                e.target.value = "";
                setPendingPhoto(file);
              }}
            />
            <span>{pendingPhoto ? `Ảnh mẫu: ${pendingPhoto.name}` : "+ Chọn ảnh mẫu (tuỳ chọn)"}</span>
          </label>
          {pendingPhoto && (
            <button
              type="button"
              onClick={() => setPendingPhoto(null)}
              className="text-danger hover:underline"
            >
              Bỏ chọn
            </button>
          )}
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="text-xs font-medium text-forest hover:underline"
          >
            {showAdvanced ? "Ẩn tuỳ chọn khác ▴" : "Tuỳ chọn khác ▾"}
          </button>
        </div>

        {showAdvanced && (
          <div className="grid gap-3 border-t border-line/70 pt-3 sm:grid-cols-2">
            <Field
              label="Giá gốc (đ, không bắt buộc)"
              inputMode="numeric"
              value={originalText}
              error={vErr.original}
              hint="Cao hơn giá bán sẽ hiện nhãn giảm giá."
              onChange={(s) => { setOriginalText(s); setVErr((c) => ({ ...c, original: "" })); }}
            />
            <Field
              label="Nhãn chọn trên trang bán (tuỳ chọn)"
              value={newVariant.options?.selector_label ?? ""}
              placeholder={`Mặc định: ${displayPreset.selectorLabel}`}
              onChange={(selector_label) =>
                setNewVariant((v) => ({ ...v, options: { ...v.options, selector_label } }))
              }
            />
          </div>
        )}

        <div>
          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-forest px-4 py-2 text-sm font-medium text-white hover:bg-forest-deep disabled:opacity-50"
          >
            {saving ? "Đang lưu…" : "Thêm phân loại"}
          </button>
        </div>
      </ValidatedForm>
    </div>
  );
}

function VariantEditRow({
  value,
  showOrderCol = false,
  rowNumber = 1,
  thumbUrl,
  onSave,
  onCancel,
  saving,
}: {
  value: VariantDto;
  showOrderCol?: boolean;
  rowNumber?: number;
  thumbUrl?: string;
  onSave: (v: VariantDto) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [v, setV] = useState(value);
  return (
    <tr>
      {showOrderCol && (
        <td className="px-3 py-2 text-xs font-medium text-ink-muted">#{rowNumber}</td>
      )}
      <td className="px-3 py-2">
        {thumbUrl ? (
          <img src={thumbUrl} alt="" className="h-10 w-10 rounded border border-line object-cover" />
        ) : (
          <span className="text-xs text-ink-muted">—</span>
        )}
      </td>
      <td className="px-3 py-2">
        <input
          value={v.title}
          onChange={(e) => setV({ ...v, title: e.target.value })}
          className="w-full rounded-sm border border-line bg-paper px-2 py-1"
        />
      </td>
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
      <td className="px-3 py-2 text-ink-muted">{v.cached_available_qty}</td>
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

function ImagesPanel({
  product,
  galleryVideoUrl,
  onGalleryVideoChange,
  onVideoBusy,
  onSaved,
}: {
  product: ProductDto;
  galleryVideoUrl: string | null;
  onGalleryVideoChange: (url: string | null) => void;
  onVideoBusy: (busy: boolean) => void;
  onSaved: () => void;
}) {
  const mapProductImages = (list?: ProductImageOut[]): ProductImageUpdateIn[] =>
    (list ?? []).map((img, idx) => ({
      r2_url: img.r2_url,
      storage_key: img.storage_key,
      alt_text: img.alt_text,
      variant_id: img.variant_id ?? null,
      sort_order: img.sort_order ?? idx,
    }));

  const initialVideoSort =
    typeof product.attributes?.gallery_video_sort_order === "number"
      ? product.attributes.gallery_video_sort_order
      : 1;
  const [images, setImages] = useState<ProductImageUpdateIn[]>(() => mapProductImages(product.images));
  const [videoSortOrder, setVideoSortOrder] = useState<number>(initialVideoSort);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setImages(mapProductImages(product.images));
  }, [product.images]);

  useEffect(() => {
    if (typeof product.attributes?.gallery_video_sort_order === "number") {
      setVideoSortOrder(product.attributes.gallery_video_sort_order);
    }
  }, [product.attributes]);

  type OrderedMediaItem =
    | { kind: "image"; idx: number; sortOrder: number; img: ProductImageUpdateIn }
    | { kind: "video"; sortOrder: number; url: string };

  const orderedMedia = useMemo<OrderedMediaItem[]>(() => {
    const items: OrderedMediaItem[] = images.map((img, idx) => ({
      kind: "image",
      idx,
      sortOrder: img.sort_order ?? idx,
      img,
    }));
    if (galleryVideoUrl) {
      items.push({
        kind: "video",
        sortOrder: videoSortOrder,
        url: galleryVideoUrl,
      });
    }
    items.sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      if (a.kind !== b.kind) return a.kind === "image" ? -1 : 1;
      if (a.kind === "image" && b.kind === "image") return a.idx - b.idx;
      return 0;
    });
    return items;
  }, [images, galleryVideoUrl, videoSortOrder]);

  const variantTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of product.variants) {
      map.set(v.id, v.title);
    }
    return map;
  }, [product.variants]);

  const firstImagePos = orderedMedia.findIndex((item) => item.kind === "image");

  async function persistOrder(nextImages: ProductImageUpdateIn[], nextVideoSort: number, msg: string) {
    setSaving(true);
    setError("");
    setSavedMsg("");
    try {
      const preparedImages = nextImages
        .map((img, idx) => ({
          ...img,
          variant_id: img.variant_id || null,
          sort_order: img.sort_order ?? idx,
        }))
        .filter((img) => img.r2_url.trim())
        .sort((a, b) => a.sort_order - b.sort_order);
      await api.adminUpdateProductImages(product.id, preparedImages);
      if (galleryVideoUrl || typeof product.attributes?.gallery_video_sort_order === "number") {
        await api.updateProduct(product.id, {
          attributes: {
            ...(product.attributes ?? {}),
            gallery_video_sort_order: nextVideoSort,
          },
        });
      }
      setImages(nextImages);
      setVideoSortOrder(nextVideoSort);
      setSavedMsg(msg);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lưu hình thất bại");
    } finally {
      setSaving(false);
    }
  }

  function moveMedia(position: number, delta: -1 | 1) {
    const target = position + delta;
    if (target < 0 || target >= orderedMedia.length || saving) return;
    const reordered = [...orderedMedia];
    [reordered[position], reordered[target]] = [reordered[target], reordered[position]];
    const nextImages = [...images];
    let nextVideoSort = videoSortOrder;
    reordered.forEach((item, seq) => {
      if (item.kind === "image") {
        nextImages[item.idx] = { ...nextImages[item.idx], sort_order: seq };
      } else {
        nextVideoSort = seq;
      }
    });
    void persistOrder(nextImages, nextVideoSort, "Đã cập nhật thứ tự hiển thị.");
  }

  async function removeGalleryVideo() {
    setSaving(true);
    setError("");
    setSavedMsg("");
    try {
      await api.deleteProductVideo(product.id, "gallery");
      onGalleryVideoChange(null);
      setSavedMsg("Đã xóa video sản phẩm.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không xóa được video.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-medium text-ink">Bộ ảnh sản phẩm ({images.length})</h3>
          <label
            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border border-forest px-4 py-1.5 text-sm font-medium text-forest transition hover:bg-forest/8 ${
              saving ? "pointer-events-none opacity-50" : ""
            }`}
          >
            <input
              type="file"
              aria-label="Thêm ảnh sản phẩm"
              accept="image/jpeg,image/png,image/webp"
              multiple
              disabled={saving}
              className="sr-only"
              onChange={async (event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (!files.length) return;
                setSaving(true);
                setError("");
                setSavedMsg("");
                try {
                  for (const file of files) {
                    const uploaded = await api.adminUploadProductImage(product.id, file, null);
                    setImages((previous) => [...previous, { ...uploaded }]);
                  }
                  setSavedMsg(`Đã thêm ${files.length} ảnh.`);
                  onSaved();
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Tải ảnh thất bại");
                } finally {
                  setSaving(false);
                }
              }}
            />
            <span>{saving ? "Đang tải…" : "+ Thêm ảnh"}</span>
          </label>
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}
        {savedMsg && <p className="text-sm text-forest">{savedMsg}</p>}

        {orderedMedia.length === 0 ? (
          <p className="rounded-sm border border-dashed border-line bg-paper px-4 py-5 text-center text-sm text-ink-muted">
            Chưa có ảnh nào. Bấm <strong>+ Thêm ảnh</strong> để tải nhiều ảnh cùng lúc.
          </p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {orderedMedia.map((item, pos) => {
              const orderControls = (
                <div className="flex shrink-0 flex-col items-center gap-1">
                  <span className="text-[11px] font-semibold text-ink-muted">#{pos + 1}</span>
                  <button
                    type="button"
                    disabled={pos === 0 || saving}
                    onClick={() => moveMedia(pos, -1)}
                    aria-label="Đưa lên"
                    title="Đưa lên"
                    className="rounded border border-line px-1.5 py-0.5 text-xs text-ink hover:border-forest hover:text-forest disabled:opacity-35"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={pos === orderedMedia.length - 1 || saving}
                    onClick={() => moveMedia(pos, 1)}
                    aria-label="Đưa xuống"
                    title="Đưa xuống"
                    className="rounded border border-line px-1.5 py-0.5 text-xs text-ink hover:border-forest hover:text-forest disabled:opacity-35"
                  >
                    ↓
                  </button>
                </div>
              );

              if (item.kind === "video") {
                return (
                  <div
                    key={`video-${item.url}`}
                    className="flex items-center gap-3 rounded-sm border border-forest/30 bg-forest/5 p-2.5"
                  >
                    {orderControls}
                    <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-sm bg-ink/90 text-white">
                      <span className="text-sm leading-none">▶</span>
                      <span className="mt-1 text-[10px] font-medium">Video</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-forest">Video sản phẩm</p>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void removeGalleryVideo()}
                      className="shrink-0 text-xs text-danger hover:underline disabled:opacity-50"
                    >
                      Xoá
                    </button>
                  </div>
                );
              }

              const { idx, img } = item;
              const variantName = img.variant_id ? variantTitleById.get(img.variant_id) : undefined;
              const isCover = pos === firstImagePos;
              return (
                <div
                  key={`${img.r2_url}-${idx}`}
                  className="flex items-center gap-3 rounded-sm border border-line bg-surface p-2.5"
                >
                  {orderControls}
                  {img.r2_url && (
                    <img src={img.r2_url} alt="" className="h-16 w-16 shrink-0 rounded-sm object-cover" />
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    {isCover && (
                      <span className="inline-block rounded-full bg-forest/10 px-2 py-0.5 text-[11px] font-medium text-forest">
                        Ảnh bìa
                      </span>
                    )}
                    <p className="truncate text-xs text-ink-muted">
                      {variantName ? `Mẫu: ${variantName}` : "Ảnh chung"}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void persistOrder(images.filter((_, i) => i !== idx), videoSortOrder, "Đã xoá ảnh.")}
                    className="shrink-0 text-xs text-danger hover:underline disabled:opacity-50"
                  >
                    Xoá
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="border-t border-line pt-4">
        <ProductVideoEditor
          productId={product.id}
          title={product.name}
          slot="gallery"
          videoUrl={galleryVideoUrl}
          onChange={onGalleryVideoChange}
          onBusy={onVideoBusy}
          heading="Video sản phẩm (hiển thị trong bộ ảnh)"
        />
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  required,
  error,
  hint,
  placeholder,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  error?: string;
  hint?: string;
  placeholder?: string;
  inputMode?: "numeric" | "decimal" | "text";
}) {
  return (
    <label className="block text-sm">
      <span className="text-ink-muted">{label}</span>
      <input
        type={type}
        inputMode={inputMode}
        value={value}
        placeholder={placeholder}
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

function FeaturedCheckbox({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 text-sm sm:col-span-2">
      <input type="checkbox" className="mt-1" checked={checked} onChange={event => onChange(event.target.checked)} />
      <span>Ưu tiên trên trang chủ
        <span className="block text-xs text-ink-muted">Hiển thị tối đa 6 sản phẩm đang bán. Trong mỗi nhóm, sản phẩm mới hơn đứng trước.</span>
      </span>
    </label>
  );
}
