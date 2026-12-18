export type ProductDisplayKind =
  | "dry_food"
  | "wet_food"
  | "litter"
  | "collar_accessory"
  | "tracker_tech"
  | "care_health"
  | "toy"
  | "general";

export type ProductDisplayPreset = {
  kind: ProductDisplayKind;
  groupLabel: string;
  defaultUnit: string;
  suggestedUnits: string[];
  selectorLabel: string;
  titlePlaceholder: string;
  quickVariants: string[];
  disallowCai: boolean;
};

const ALL_COMMON_UNITS = [
  "túi",
  "gói",
  "bao",
  "lon",
  "hộp",
  "chai",
  "tuýp",
  "chiếc",
  "cái",
  "bộ",
  "lốc",
  "thùng",
  "kg",
];

const PRESETS: Record<ProductDisplayKind, ProductDisplayPreset> = {
  dry_food: {
    kind: "dry_food",
    groupLabel: "Đồ ăn hạt / Bánh thưởng",
    defaultUnit: "túi",
    suggestedUnits: ["túi", "gói", "bao", "hộp", "kg"],
    selectorLabel: "Chọn khối lượng",
    titlePlaceholder: "VD: 500 g, 1 kg, 2 kg, Gà · 1 kg",
    quickVariants: ["500 g", "1 kg", "2 kg", "5 kg"],
    disallowCai: true,
  },
  wet_food: {
    kind: "wet_food",
    groupLabel: "Pate / Đồ ăn ướt",
    defaultUnit: "gói",
    suggestedUnits: ["gói", "lon", "hộp", "tuýp", "lốc", "chai"],
    selectorLabel: "Chọn vị / quy cách",
    titlePlaceholder: "VD: Gà 70 g, Cá ngừ 85 g, Lon 400 g",
    quickVariants: ["Gà 70 g", "Cá ngừ 85 g", "Lon 400 g", "Lốc 4 gói"],
    disallowCai: true,
  },
  litter: {
    kind: "litter",
    groupLabel: "Cát vệ sinh / Tã lót",
    defaultUnit: "túi",
    suggestedUnits: ["túi", "bao", "thùng", "gói"],
    selectorLabel: "Chọn mùi & dung tích",
    titlePlaceholder: "VD: 6 L · Cà phê, 6 L · Lavender, 10 L · Không mùi",
    quickVariants: ["6 L · Cà phê", "6 L · Lavender", "6 L · Trà xanh", "10 L · Không mùi"],
    disallowCai: true,
  },
  collar_accessory: {
    kind: "collar_accessory",
    groupLabel: "Vòng cổ / Phụ kiện",
    defaultUnit: "chiếc",
    suggestedUnits: ["chiếc", "bộ", "cái"],
    selectorLabel: "Chọn kích cỡ / màu",
    titlePlaceholder: "VD: Size S · Đỏ, Size M · Xanh, Size L",
    quickVariants: ["Size S", "Size M", "Size L", "Size S · Đỏ", "Size M · Xanh"],
    disallowCai: false,
  },
  tracker_tech: {
    kind: "tracker_tech",
    groupLabel: "Định vị / Thiết bị",
    defaultUnit: "chiếc",
    suggestedUnits: ["chiếc", "bộ", "cái"],
    selectorLabel: "Chọn phiên bản / màu",
    titlePlaceholder: "VD: Đen, Trắng, Bản kèm vòng cổ",
    quickVariants: ["Đen", "Trắng", "Xanh rêu", "Bản kèm vòng cổ"],
    disallowCai: false,
  },
  care_health: {
    kind: "care_health",
    groupLabel: "Chăm sóc / Y tế",
    defaultUnit: "chai",
    suggestedUnits: ["chai", "tuýp", "hộp", "ống", "lọ", "gói"],
    selectorLabel: "Chọn dung tích / loại",
    titlePlaceholder: "VD: 250 ml, 500 ml, Hộp 3 tuýp",
    quickVariants: ["250 ml", "500 ml", "Hộp 1 tuýp", "Hộp 3 tuýp"],
    disallowCai: true,
  },
  toy: {
    kind: "toy",
    groupLabel: "Đồ chơi",
    defaultUnit: "cái",
    suggestedUnits: ["cái", "chiếc", "bộ"],
    selectorLabel: "Chọn mẫu",
    titlePlaceholder: "VD: Chuột bông, Bóng chuông · Xanh, Size M",
    quickVariants: ["Mặc định", "Bóng chuông", "Cần câu lông vũ", "Trụ cào size M"],
    disallowCai: false,
  },
  general: {
    kind: "general",
    groupLabel: "Sản phẩm chung",
    defaultUnit: "cái",
    suggestedUnits: ALL_COMMON_UNITS,
    selectorLabel: "Chọn phân loại",
    titlePlaceholder: "VD: Mặc định, 500 g, Size M",
    quickVariants: ["Mặc định", "500 g", "1 kg", "Size S", "Size M"],
    disallowCai: false,
  },
};

function stripAccents(text: string): string {
  return text
    .toLocaleLowerCase("vi-VN")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[-_/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasAny(haystack: string, keywords: string[]): boolean {
  return keywords.some((kw) => {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|\\s)${escaped}(\\s|$)`).test(haystack);
  });
}

function containsAny(haystack: string, keywords: string[]): boolean {
  return keywords.some((kw) => haystack.includes(kw));
}

export function isWeightOrVolumeText(text: string | null | undefined): boolean {
  if (!text) return false;
  return /\b\d+(?:[.,]\d+)?\s*(?:kg|g|gr|gam|l|lit|lít|ml)\b/i.test(text);
}

export function isDefaultVariantTitle(title: string | null | undefined): boolean {
  const normalized = stripAccents(title ?? "");
  return !normalized || normalized === "mac dinh" || normalized === "default" || normalized === "co ban";
}

export function detectProductDisplayKind(input: {
  categorySlug?: string | null;
  categoryName?: string | null;
  productName?: string | null;
  productSlug?: string | null;
}): ProductDisplayKind {
  const rawCombined = [
    input.categoryName ?? "",
    input.categorySlug ?? "",
    input.productName ?? "",
    input.productSlug ?? "",
  ]
    .join(" ")
    .toLocaleLowerCase("vi-VN");

  const catNormalized = stripAccents(`${input.categoryName ?? ""} ${input.categorySlug ?? ""}`);
  const prodNormalized = stripAccents(`${input.productName ?? ""} ${input.productSlug ?? ""}`);
  const combined = `${catNormalized} ${prodNormalized}`.trim();

  // Check Vietnamese accented "cát" or explicit litter slugs first so English "cat" (mèo) never false-matches.
  if (
    /\bcát\b/.test(rawCombined) ||
    containsAny(combined, [
      "cat ve sinh",
      "cat meo",
      "cat dau nanh",
      "cat dat set",
      "cat bentonite",
      "cat go",
      "cat thuy tinh",
      "cat khong mui",
      "litter",
      "ta lot",
      "bim cho",
      "bim meo",
      "khay ve sinh",
    ])
  ) {
    // Distinguish litter box (khay vệ sinh) from actual litter bags
    if (containsAny(prodNormalized, ["khay ve sinh", "nha ve sinh", "xeng"])) {
      return "collar_accessory";
    }
    return "litter";
  }

  // Trackers & smart devices
  if (
    containsAny(combined, [
      "dinh vi",
      "gps",
      "airtag",
      "tracker",
      "may cho an",
      "may loc nuoc",
      "thiet bi",
      "camera",
    ])
  ) {
    return "tracker_tech";
  }

  // Wet food / pate / soup treats / milk (before dry food)
  if (
    containsAny(combined, [
      "pate",
      "pa te",
      "sup thuong",
      "thuc an uot",
      "do an uot",
      "do uot",
      "xot",
      "sot",
      "sua bot",
      "sua cho",
      "sua meo",
      "wet food",
    ])
  ) {
    return "wet_food";
  }

  // Care & health (before collars/toys/food so sữa tắm, nhỏ gáy, thuốc match cleanly)
  if (
    containsAny(combined, [
      "sua tam",
      "dau goi",
      "xit khu mui",
      "khu mui",
      "nho gay",
      "tay giun",
      "ve ran",
      "thuoc",
      "vitamin",
      "gel dinh duong",
      "cham soc",
      "y te",
      "ve sinh tai",
      "ve sinh mat",
      "nuoc nho mat",
    ])
  ) {
    return "care_health";
  }

  // Toys
  if (
    containsAny(combined, [
      "do choi",
      "toy",
      "can cau",
      "tru cao",
      "ban cao",
      "nhoi bong",
      "bong chuong",
      "catnip",
      "co meo",
    ])
  ) {
    return "toy";
  }

  // Collars, leashes, name tags, clothes, carriers, bowls
  if (
    containsAny(combined, [
      "vong co",
      "day dat",
      "the ten",
      "bang ten",
      "quan ao",
      "phu kien",
      "collar",
      "leash",
      "harness",
      "yem dat",
      "balo",
      "tui van chuyen",
      "long van chuyen",
      "chuong",
      "bat an",
      "o nem",
      "dem ngu",
    ]) ||
    hasAny(catNormalized, ["ao", "nem"])
  ) {
    return "collar_accessory";
  }

  // Dry food / kibble / snacks
  if (
    /\bhạt\b/.test(rawCombined) ||
    containsAny(combined, [
      "thuc an",
      "do an",
      "hat kho",
      "hat cho",
      "hat meo",
      "banh thuong",
      "snack",
      "xuong gam",
      "kibble",
      "food",
      "dinh duong",
    ]) ||
    hasAny(combined, ["hat"])
  ) {
    return "dry_food";
  }

  return "general";
}

export function getProductDisplayPreset(input: {
  categorySlug?: string | null;
  categoryName?: string | null;
  productName?: string | null;
  productSlug?: string | null;
}): ProductDisplayPreset {
  const kind = detectProductDisplayKind(input);
  const base = PRESETS[kind];
  const combined = stripAccents(
    `${input.categoryName ?? ""} ${input.productName ?? ""} ${input.productSlug ?? ""}`,
  );

  // Refine defaultUnit based on product name hints
  if (kind === "wet_food") {
    if (hasAny(combined, ["lon"])) return { ...base, defaultUnit: "lon" };
    if (hasAny(combined, ["hop"])) return { ...base, defaultUnit: "hộp" };
    if (hasAny(combined, ["chai"])) return { ...base, defaultUnit: "chai" };
    if (hasAny(combined, ["tuyp"])) return { ...base, defaultUnit: "tuýp" };
  }
  if (kind === "dry_food") {
    if (containsAny(combined, ["banh thuong", "snack", "xuong gam"])) {
      return { ...base, defaultUnit: "gói", selectorLabel: "Chọn vị / khối lượng" };
    }
  }
  if (kind === "litter") {
    if (containsAny(combined, ["dat set", "bentonite", "bao"])) {
      return { ...base, defaultUnit: "bao" };
    }
  }
  if (kind === "collar_accessory" || kind === "tracker_tech" || kind === "toy") {
    if (hasAny(combined, ["bo", "set"])) {
      return { ...base, defaultUnit: "bộ" };
    }
  }
  if (kind === "care_health") {
    if (containsAny(combined, ["nho gay", "ong"])) return { ...base, defaultUnit: "ống" };
    if (containsAny(combined, ["gel", "tuyp"])) return { ...base, defaultUnit: "tuýp" };
    if (containsAny(combined, ["vien", "hop"])) return { ...base, defaultUnit: "hộp" };
  }

  return base;
}

/**
 * Resolves the unit to show on the storefront.
 * If stored unit is missing, or is the legacy default "cái" on a food/litter/care item
 * (or on any weight/volume variant), falls back to the category preset's natural unit.
 */
export function resolveDisplayUnit(input: {
  rawUnit?: string | null;
  variantTitle?: string | null;
  isCombo?: boolean;
  categorySlug?: string | null;
  categoryName?: string | null;
  productName?: string | null;
  productSlug?: string | null;
}): string {
  if (input.isCombo) return "combo";

  const cleaned = (input.rawUnit ?? "").trim();
  const preset = getProductDisplayPreset(input);
  const titleNorm = stripAccents(input.variantTitle ?? "");

  // Infer smarter unit from variant title when raw unit is empty or mismatched "cái"
  const isLegacyCai = stripAccents(cleaned) === "cai";
  const shouldOverrideLegacy =
    !cleaned ||
    (isLegacyCai && (preset.disallowCai || isWeightOrVolumeText(input.variantTitle)));

  if (!shouldOverrideLegacy) {
    return cleaned;
  }

  if (hasAny(titleNorm, ["lon"])) return "lon";
  if (hasAny(titleNorm, ["hop"])) return "hộp";
  if (hasAny(titleNorm, ["chai"])) return "chai";
  if (hasAny(titleNorm, ["tuyp"])) return "tuýp";
  if (hasAny(titleNorm, ["loc"])) return "lốc";
  if (hasAny(titleNorm, ["thung"])) return "thùng";
  if (hasAny(titleNorm, ["bao"])) return "bao";
  if (hasAny(titleNorm, ["goi"])) return "gói";
  if (hasAny(titleNorm, ["tui"])) return "túi";

  if (preset.disallowCai) return preset.defaultUnit;
  if (isWeightOrVolumeText(input.variantTitle)) {
    return /\b\d+(?:[.,]\d+)?\s*ml\b/i.test(input.variantTitle ?? "") ? "chai" : "túi";
  }

  return preset.defaultUnit || "cái";
}

/**
 * Resolves the heading shown above the variant pill buttons (replaces generic "Chọn loại").
 */
export function resolveSelectorLabel(input: {
  customLabel?: string | null;
  categorySlug?: string | null;
  categoryName?: string | null;
  productName?: string | null;
  productSlug?: string | null;
  variantTitles?: string[];
}): string {
  const custom = (input.customLabel ?? "").trim();
  if (custom) return custom;

  const preset = getProductDisplayPreset(input);
  const titles = (input.variantTitles ?? []).filter((t) => !isDefaultVariantTitle(t));

  if (titles.length > 0) {
    const allWeight = titles.every((t) =>
      /^\d+(?:[.,]\d+)?\s*(?:kg|g|gr|gam)$/i.test(t.trim()),
    );
    const allVolume = titles.every((t) =>
      /^\d+(?:[.,]\d+)?\s*(?:l|lit|lít|ml)$/i.test(t.trim()),
    );
    const allSize = titles.every((t) =>
      /^(?:size\s*)?(?:xs|s|m|l|xl|xxl|2xl|nhỏ|vừa|lớn)$/i.test(t.trim()),
    );
    const hasComposite = titles.some((t) => t.includes("·") || t.includes("-") || t.includes("/"));

    if (allWeight) return "Chọn khối lượng";
    if (allVolume) return "Chọn dung tích";
    if (allSize) return "Chọn kích cỡ";

    if (preset.kind === "dry_food" && hasComposite) {
      return "Chọn vị & khối lượng";
    }
    if (preset.kind === "litter" && !hasComposite && titles.every((t) => isWeightOrVolumeText(t))) {
      return "Chọn dung tích";
    }
  }

  return preset.selectorLabel;
}

/**
 * Soft warning for Admin when variant title & unit look mismatched (e.g. "500 g" + "cái").
 */
export function getUnitMismatchWarning(input: {
  unit?: string | null;
  variantTitle?: string | null;
  categorySlug?: string | null;
  categoryName?: string | null;
  productName?: string | null;
}): string | null {
  const unitNorm = stripAccents(input.unit ?? "");
  if (!unitNorm) return null;

  const preset = getProductDisplayPreset(input);

  if (unitNorm === "cai" && (preset.disallowCai || isWeightOrVolumeText(input.variantTitle))) {
    const suggestions = preset.suggestedUnits.slice(0, 4).join(", ");
    return `Đơn vị "cái" chưa hợp với ${preset.groupLabel.toLocaleLowerCase("vi-VN")}. Nên đổi sang: ${suggestions}.`;
  }

  return null;
}

export { ALL_COMMON_UNITS };
