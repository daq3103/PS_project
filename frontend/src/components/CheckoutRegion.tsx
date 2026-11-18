"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { shippingLocationKey, type ShippingProvince } from "@/lib/shipping-location";

export function useCheckoutRegion() {
  const [provinces, setProvinces] = useState<ShippingProvince[]>([]);
  const [provinceName, setProvinceName] = useState("");
  const [district, setDistrict] = useState("");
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

  const prefill = useCallback((province: string, districtName: string) => {
    if (edited.current) return;
    setProvinceName(province);
    setDistrict(districtName);
  }, []);

  const province = provinces.find(entry => shippingLocationKey(entry.name) === shippingLocationKey(provinceName));

  return {
    provinces, province, district, catalogError, prefill,
    selectProvince(id: string) {
      edited.current = true;
      setProvinceName(provinces.find(entry => String(entry.id) === id)?.name ?? "");
      setDistrict("");
    },
    changeDistrict(value: string) {
      edited.current = true;
      setDistrict(value);
    },
    shippingFields: {
      province_id: province?.id,
      province: province?.name ?? (catalogError ? provinceName.trim() || undefined : undefined),
      district: district.trim() || undefined,
    },
  };
}

export function CheckoutRegion({ region, onChange }: {
  region: ReturnType<typeof useCheckoutRegion>;
  onChange: () => void;
}) {
  const inputClass = "mt-1 block w-full rounded-lg border border-line bg-paper px-3 py-2";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">
        Tỉnh/thành phố
        <select name="shipping_province" className={inputClass} value={region.province?.id ?? ""} disabled={!region.provinces.length}
          required={region.provinces.length > 0}
          onChange={event => { region.selectProvince(event.target.value); onChange(); }}>
          <option value="">{region.catalogError ? "Không tải được danh mục tỉnh" : "Chọn tỉnh/thành phố"}</option>
          {region.provinces.map(province => <option key={province.id} value={province.id}>{province.name}</option>)}
        </select>
      </label>
      <label className="text-sm">
        Quận/huyện (nếu có)
        <input className={inputClass} value={region.district} maxLength={100}
          onChange={event => { region.changeDistrict(event.target.value); onChange(); }} />
        <span className="mt-1 block text-xs text-ink-muted">Dùng để áp dụng miễn phí giao hàng theo quận/huyện.</span>
      </label>
    </div>
  );
}
