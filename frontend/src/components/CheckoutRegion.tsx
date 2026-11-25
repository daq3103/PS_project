"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { shippingLocationKey, type ShippingProvince } from "@/lib/shipping-location";

export function useCheckoutRegion() {
  const [provinces, setProvinces] = useState<ShippingProvince[]>([]);
  const [provinceName, setProvinceName] = useState("");
  const [catalogError, setCatalogError] = useState(false);
  const edited = useRef(false);

  useEffect(() => {
    let active = true;
    api.communityLocations().then(data => {
      if (active) setProvinces(data.provinces);
    }).catch(() => {
      if (active) setCatalogError(true);
    });
    return () => { active = false; };
  }, []);

  const prefill = useCallback((province: string, _districtName?: string) => {
    void _districtName;
    if (edited.current) return;
    setProvinceName(province);
  }, []);

  const province = provinces.find(entry => shippingLocationKey(entry.name) === shippingLocationKey(provinceName));

  return {
    provinces, province, catalogError, prefill,
    selectProvince(id: string) {
      edited.current = true;
      setProvinceName(provinces.find(entry => String(entry.id) === id)?.name ?? "");
    },
    shippingFields: {
      province_id: province?.id,
      province: province?.name ?? (catalogError ? provinceName.trim() || undefined : undefined),
    },
  };
}

export function CheckoutRegion({ region, onChange }: {
  region: ReturnType<typeof useCheckoutRegion>;
  onChange: () => void;
}) {
  const inputClass = "mt-1 block w-full rounded-lg border border-line bg-paper px-3 py-2";
  return (
    <div className="mb-3">
      <label className="block text-sm">
        Tỉnh/thành phố
        <select name="shipping_province" className={inputClass} value={region.province?.id ?? ""} disabled={!region.provinces.length}
          required={region.provinces.length > 0}
          onChange={event => { region.selectProvince(event.target.value); onChange(); }}>
          <option value="">{region.catalogError ? "Không tải được danh mục tỉnh" : "Chọn tỉnh/thành phố"}</option>
          {region.provinces.map(province => <option key={province.id} value={province.id}>{province.name}</option>)}
        </select>
      </label>
    </div>
  );
}
