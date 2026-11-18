"use client";

import Image from "next/image";
import { useState } from "react";

type Photo = {src: string; alt: string};
export function ProductMediaGallery({photos, title}: {photos: Photo[]; title: string}) {
  const [selected, setSelected] = useState(0);
  const current = photos[selected] ?? photos[0];
  return <div className="min-w-0 space-y-3">
    <div className="relative aspect-[4/5] overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
      <Image src={current.src} alt={current.alt || title} unoptimized fill priority sizes="(max-width: 768px) 100vw, 50vw" className="object-contain" />
    </div>
    {photos.length > 1 && <div aria-label="Ảnh sản phẩm" className="grid grid-cols-4 gap-2 sm:grid-cols-5">
      {photos.map((photo, index) => <button key={`${photo.src}-${index}`} type="button" onClick={() => setSelected(index)} aria-label={`Xem ảnh ${index + 1} của ${title}`} aria-pressed={selected === index} className={`relative aspect-square overflow-hidden rounded-xl border-2 bg-surface ${selected === index ? "border-forest" : "border-line hover:border-forest/50"}`}>
        <Image src={photo.src} alt={photo.alt || `${title} — ảnh ${index + 1}`} unoptimized fill loading="lazy" sizes="120px" className="object-contain" />
      </button>)}
    </div>}
  </div>;
}
