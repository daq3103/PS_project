"use client";

import { useEffect, useState } from "react";
import { api, type FreeShipZone } from "@/lib/api-client";
import { formatVnd } from "@/lib/format";

type MergedArea = {
  province_id: number;
  province_name: string;
  districts: string[];
  wholeProvince: boolean;
};

export function formatFreeShipLines(zones: FreeShipZone[]): { minimum: number; text: string }[] {
  const grouped = new Map<number, Map<number, MergedArea>>();

  for (const zone of zones) {
    if (!zone || typeof zone.minimum_subtotal !== "number" || !Array.isArray(zone.areas)) continue;
    let byProvince = grouped.get(zone.minimum_subtotal);
    if (!byProvince) {
      byProvince = new Map();
      grouped.set(zone.minimum_subtotal, byProvince);
    }
    for (const area of zone.areas) {
      const name = area?.province_name?.trim();
      if (!name) continue;
      const incoming = (area.districts ?? []).map((d) => d.trim()).filter(Boolean);
      const existing = byProvince.get(area.province_id);
      if (!existing) {
        byProvince.set(area.province_id, {
          province_id: area.province_id,
          province_name: name,
          districts: incoming,
          wholeProvince: incoming.length === 0,
        });
      } else if (incoming.length === 0) {
        existing.wholeProvince = true;
        existing.districts = [];
      } else if (!existing.wholeProvince) {
        const seen = new Set(existing.districts.map((d) => d.toLocaleLowerCase("vi-VN")));
        for (const d of incoming) {
          const key = d.toLocaleLowerCase("vi-VN");
          if (!seen.has(key)) {
            seen.add(key);
            existing.districts.push(d);
          }
        }
      }
    }
  }

  const lines: { minimum: number; text: string }[] = [];
  const minimums = Array.from(grouped.keys()).sort((a, b) => a - b);
  for (const minimum of minimums) {
    const byProvince = grouped.get(minimum)!;
    const parts: string[] = [];
    for (const area of byProvince.values()) {
      parts.push(
        !area.wholeProvince && area.districts.length > 0
          ? `${area.province_name} (${area.districts.join(", ")})`
          : area.province_name,
      );
    }
    if (parts.length === 0) continue;
    const regions = parts.join(", ");
    lines.push({
      minimum,
      text:
        minimum > 0
          ? `Free ship đơn từ ${formatVnd(minimum)}: ${regions}`
          : `Free ship: ${regions}`,
    });
  }
  return lines;
}

export function FreeShipZones() {
  const [zones, setZones] = useState<FreeShipZone[] | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .freeShipZones()
      .then((res) => {
        if (alive) setZones(Array.isArray(res?.zones) ? res.zones : []);
      })
      .catch(() => {
        if (alive) setZones([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!zones || zones.length === 0) return null;
  const lines = formatFreeShipLines(zones);
  if (lines.length === 0) return null;

  return (
    <div className="mt-2 space-y-1 rounded-md border border-forest/20 bg-forest/5 px-2.5 py-1.5 text-xs leading-snug text-forest">
      {lines.map((line) => (
        <p key={line.minimum} className="flex items-start gap-1.5">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest"
          >
            <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" />
            <path d="M15 18H9" />
            <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14" />
            <circle cx="17" cy="18" r="2" />
            <circle cx="7" cy="18" r="2" />
          </svg>
          <span className="min-w-0 break-words">{line.text}</span>
        </p>
      ))}
    </div>
  );
}
