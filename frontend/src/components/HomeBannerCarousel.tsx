"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { HomeBannerSettings, HomeBannerSlide } from "@/lib/api-client";

export function HomeBannerCarousel({settings}: {settings: HomeBannerSettings}) {
  const slides = settings.slides.filter(slide => slide.is_active);
  if (!settings.enabled || !slides.length) return null;
  return <Carousel key={slides.map(slide => slide.id + slide.image_key).join("|")} slides={slides} seconds={settings.interval_seconds} />;
}

function Carousel({slides, seconds}: {slides: HomeBannerSlide[]; seconds: number}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(true);
  const [firstLoaded, setFirstLoaded] = useState(false);
  const [mounted, setMounted] = useState(() => new Set([slides[0].id]));
  const touch = useRef<{x: number; y: number} | null>(null);
  const multiple = slides.length > 1;
  useEffect(() => {
    const visibility = () => setVisible(document.visibilityState !== "hidden");
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const motion = () => { if (media.matches) setPaused(true); };
    visibility(); motion();
    document.addEventListener("visibilitychange", visibility);
    media.addEventListener("change", motion);
    return () => { document.removeEventListener("visibilitychange", visibility); media.removeEventListener("change", motion); };
  }, []);
  useEffect(() => {
    if (!multiple || paused || hovered || focused || !visible) return;
    const timer = setTimeout(() => setIndex(current => (current + 1) % slides.length), Math.max(2, Math.min(60, seconds)) * 1000);
    return () => clearTimeout(timer);
  }, [index, seconds, multiple, paused, hovered, focused, visible, slides.length]);
  useEffect(() => {
    setMounted(previous => {
      const next = new Set(previous); next.add(slides[index].id);
      if (firstLoaded && multiple) next.add(slides[(index + 1) % slides.length].id);
      return next;
    });
  }, [index, firstLoaded, multiple, slides]);
  function move(delta: number) { setIndex(current => (current + delta + slides.length) % slides.length); }
  return <section aria-label="Quảng cáo và ưu đãi" aria-roledescription="băng chuyền" className="relative overflow-hidden rounded-3xl border border-line bg-surface"
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}
    onTouchStart={event => { touch.current = {x: event.touches[0].clientX, y: event.touches[0].clientY}; }}
    onTouchEnd={event => { const start = touch.current; touch.current = null; if (!start || !multiple) return; const dx = event.changedTouches[0].clientX - start.x, dy = event.changedTouches[0].clientY - start.y; if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1); }}>
    <div className="flex transition-transform duration-700 ease-out motion-reduce:transition-none" style={{transform: `translate3d(-${index * 100}%, 0, 0)`}}>
      {slides.map((slide, position) => <div key={slide.id} className="relative aspect-[8/3] w-full shrink-0 bg-paper" aria-hidden={position !== index} aria-label={`Ảnh ${position + 1} / ${slides.length}`}>
        {(mounted.has(slide.id) || position === index) && (slide.href ? <Link href={slide.href} tabIndex={position === index ? 0 : -1} className="absolute inset-0 block">
          <Image src={slide.image_url} alt={slide.alt_text} fill unoptimized priority={position === 0} sizes="(max-width: 1200px) 100vw, 1200px" className="object-contain" onLoad={() => { if (position === 0) setFirstLoaded(true); }} />
        </Link> : <Image src={slide.image_url} alt={slide.alt_text} fill unoptimized priority={position === 0} sizes="(max-width: 1200px) 100vw, 1200px" className="object-contain" onLoad={() => { if (position === 0) setFirstLoaded(true); }} />)}
      </div>)}
    </div>
    {multiple && <div className="flex items-center justify-between gap-2 border-t border-line bg-surface px-3 py-1.5 sm:px-5">
      <div className="flex flex-wrap items-center gap-1" aria-label="Chọn banner">{slides.map((slide, position) => <button key={slide.id} type="button" aria-label={`Xem banner ${position + 1}`} aria-current={position === index ? "true" : undefined} onClick={() => setIndex(position)} className="flex h-9 w-7 items-center justify-center"><span className={`h-2 rounded-full transition-all motion-reduce:transition-none ${position === index ? "w-5 bg-forest" : "w-2 bg-line"}`} /></button>)}</div>
      <div className="flex shrink-0 items-center gap-1">
        <button type="button" onClick={() => move(-1)} aria-label="Banner trước" className="h-9 w-9 rounded-full font-semibold text-forest hover:bg-forest/10">←</button>
        <button type="button" onClick={() => setPaused(value => !value)} aria-label={paused ? "Bật tự chuyển banner" : "Tạm dừng tự chuyển banner"} aria-pressed={paused} className="min-h-9 rounded-full px-2 text-xs font-semibold text-forest hover:bg-forest/10">{paused ? "Phát" : "Tạm dừng"}</button>
        <button type="button" onClick={() => move(1)} aria-label="Banner tiếp theo" className="h-9 w-9 rounded-full font-semibold text-forest hover:bg-forest/10">→</button>
      </div>
    </div>}
  </section>;
}
