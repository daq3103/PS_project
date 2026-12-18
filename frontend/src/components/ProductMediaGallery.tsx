"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useProductVariant } from "./ProductVariantContext";

export type ProductPhoto = {
  src: string;
  alt: string;
  variantId?: string | null;
  sortOrder?: number;
};

type MediaItem =
  | { kind: "image"; src: string; alt: string; variantId?: string | null; sortOrder: number; origIdx: number }
  | { kind: "video"; src: string; poster?: string; sortOrder: number; origIdx: number };

const AUTO_SLIDE_INTERVAL_MS = 4500;

function findVariantMediaIndex(items: MediaItem[], variantId: string): number {
  if (!variantId) return -1;
  return items.findIndex((item) => item.kind === "image" && item.variantId === variantId);
}

export function ProductMediaGallery({
  photos,
  videoUrl,
  videoSortOrder,
  title,
}: {
  photos: ProductPhoto[];
  videoUrl?: string | null;
  videoSortOrder?: number | null;
  title: string;
}) {
  const variantCtx = useProductVariant();
  const selectedVariantId = variantCtx?.selectedVariantId ?? "";

  const mediaItems = useMemo<MediaItem[]>(() => {
    const items: MediaItem[] = photos.map((p, idx) => ({
      kind: "image",
      src: p.src,
      alt: p.alt,
      variantId: p.variantId ?? null,
      sortOrder: p.sortOrder ?? idx,
      origIdx: idx,
    }));
    const cleanedVideo = videoUrl?.trim();
    if (cleanedVideo) {
      const defaultVideoOrder =
        photos.length > 0 ? (photos[0].sortOrder ?? 0) + 0.5 : 0;
      items.push({
        kind: "video",
        src: cleanedVideo,
        poster: photos[0]?.src,
        sortOrder:
          typeof videoSortOrder === "number" ? videoSortOrder : defaultVideoOrder,
        origIdx: photos.length,
      });
    }
    items.sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      if (a.kind !== b.kind) return a.kind === "image" ? -1 : 1;
      return a.origIdx - b.origIdx;
    });
    return items;
  }, [photos, videoUrl, videoSortOrder]);

  const count = mediaItems.length;
  const [selected, setSelected] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focusedInside, setFocusedInside] = useState(false);
  const [docHidden, setDocHidden] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const prevVariantIdRef = useRef(selectedVariantId);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const fromUrl = new URLSearchParams(window.location.search).get("variant");
    if (fromUrl) {
      const idx = findVariantMediaIndex(mediaItems, fromUrl);
      if (idx >= 0) setSelected(idx);
    }
    // Only check initial URL ?variant= once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (prevVariantIdRef.current !== selectedVariantId) {
      prevVariantIdRef.current = selectedVariantId;
      const idx = findVariantMediaIndex(mediaItems, selectedVariantId);
      if (idx >= 0) {
        setSelected(idx);
      }
      setVideoPlaying(false);
      setVideoFailed(false);
    }
  }, [selectedVariantId, mediaItems]);

  useEffect(() => {
    setVideoPlaying(false);
    setVideoFailed(false);
  }, [selected]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onMqChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onMqChange);

    const onVisibility = () => setDocHidden(document.hidden);
    setDocHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      mq.removeEventListener("change", onMqChange);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const safeIndex = count > 0 ? Math.min(selected, count - 1) : 0;
  const activeItem = mediaItems[safeIndex];
  const isPlayingVideo = activeItem?.kind === "video" && videoPlaying;

  const goPrev = useCallback(() => {
    if (count <= 1) return;
    setSelected((prev) => (prev - 1 + count) % count);
  }, [count]);

  const goNext = useCallback(() => {
    if (count <= 1) return;
    setSelected((prev) => (prev + 1) % count);
  }, [count]);

  const paused = hovered || focusedInside || docHidden || reducedMotion || videoPlaying;

  useEffect(() => {
    if (count <= 1 || paused) return;
    const timer = window.setTimeout(() => {
      setSelected((prev) => (prev + 1) % count);
    }, AUTO_SLIDE_INTERVAL_MS);
    return () => window.clearTimeout(timer);
  }, [count, paused, safeIndex]);

  if (count === 0) return null;

  const renderThumbButton = (
    item: (typeof mediaItems)[number],
    index: number,
    variant: "overlay" | "grid",
  ) => {
    const isActive = safeIndex === index;
    const isOverlay = variant === "overlay";
    const sizeAndBorderClass = isOverlay
      ? `h-11 w-11 shrink-0 rounded-lg border-2 transition ${
          isActive
            ? "border-white ring-1 ring-white/80"
            : "border-white/45 opacity-85 hover:opacity-100"
        }`
      : `aspect-square rounded-xl border-2 ${
          isActive ? "border-forest" : "border-line hover:border-forest/50"
        }`;

    if (item.kind === "video") {
      return (
        <button
          key={`${variant}-thumb-video-${item.src}`}
          type="button"
          onClick={() => setSelected(index)}
          aria-label={`Xem video của ${title}`}
          aria-pressed={isActive}
          className={`relative flex items-center justify-center overflow-hidden bg-ink/85 text-white ${sizeAndBorderClass}`}
        >
          {item.poster && (
            <Image
              src={item.poster}
              alt=""
              unoptimized
              fill
              loading="lazy"
              sizes={isOverlay ? "48px" : "120px"}
              className="object-contain opacity-45"
            />
          )}
          <span className="relative z-10 flex flex-col items-center gap-0.5">
            <span
              className={`flex items-center justify-center rounded-full bg-forest/95 text-white shadow ${
                isOverlay ? "h-5 w-5 text-[10px]" : "h-7 w-7 text-xs"
              }`}
            >
              ▶
            </span>
            {!isOverlay && (
              <span className="rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium leading-none">
                Video
              </span>
            )}
          </span>
        </button>
      );
    }

    return (
      <button
        key={`${variant}-${item.src}-${index}`}
        type="button"
        onClick={() => setSelected(index)}
        aria-label={`Xem ảnh ${index + 1} của ${title}`}
        aria-pressed={isActive}
        className={`relative overflow-hidden ${isOverlay ? "bg-white/90" : "bg-surface"} ${sizeAndBorderClass}`}
      >
        <Image
          src={item.src}
          alt={item.alt || `${title} — ảnh ${index + 1}`}
          unoptimized
          fill
          loading="lazy"
          sizes={isOverlay ? "48px" : "120px"}
          className={isOverlay ? "object-cover" : "object-contain"}
        />
      </button>
    );
  };

  return (
    <div
      className="min-w-0 space-y-3"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocusedInside(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setFocusedInside(false);
        }
      }}
    >
      <div
        className="group relative aspect-square touch-pan-y overflow-hidden rounded-2xl border border-line bg-surface shadow-sm md:aspect-[4/5]"
        onTouchStart={(e) => {
          if (count <= 1 || e.touches.length !== 1) return;
          touchStartRef.current = {
            x: e.touches[0].clientX,
            y: e.touches[0].clientY,
          };
        }}
        onTouchEnd={(e) => {
          if (count <= 1 || !touchStartRef.current || e.changedTouches.length === 0) return;
          const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
          const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
          touchStartRef.current = null;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
            if (dx < 0) goNext();
            else goPrev();
          }
        }}
      >
        <div
          className="flex h-full w-full transition-transform duration-500 ease-out motion-reduce:transition-none"
          style={{ transform: `translateX(-${safeIndex * 100}%)` }}
        >
          {mediaItems.map((item, index) => {
            if (item.kind === "video") {
              const showPlayer = safeIndex === index && videoPlaying;
              return (
                <div
                  key={`video-${item.src}`}
                  className="relative flex h-full w-full shrink-0 items-center justify-center bg-black/90"
                >
                  {showPlayer ? (
                    <div className="relative flex h-full w-full flex-col items-center justify-center bg-black">
                      <video
                        src={item.src}
                        controls
                        autoPlay
                        playsInline
                        preload="metadata"
                        aria-label={`Video ${title}`}
                        onError={() => setVideoFailed(true)}
                        className="h-full w-full object-contain"
                      >
                        Trình duyệt chưa hỗ trợ phát video.
                      </video>
                      {videoFailed && (
                        <p
                          role="alert"
                          className="absolute bottom-12 left-4 right-4 rounded bg-black/80 p-2 text-center text-xs text-white"
                        >
                          Không phát được video. Vui lòng thử lại sau hoặc kiểm tra định dạng MP4.
                        </p>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setVideoFailed(false);
                        setVideoPlaying(true);
                      }}
                      aria-label={`Phát video ${title}`}
                      className={`relative flex h-full w-full flex-col items-center justify-center gap-2.5 text-white transition hover:bg-black/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-forest ${
                        count > 1 ? "pb-12 md:pb-0" : ""
                      }`}
                    >
                      {item.poster && (
                        <Image
                          src={item.poster}
                          alt={title}
                          unoptimized
                          fill
                          sizes="(max-width: 768px) 100vw, 50vw"
                          className="object-contain opacity-45"
                        />
                      )}
                      <span className="relative z-10 flex h-16 w-16 items-center justify-center rounded-full bg-forest text-2xl text-white shadow-lg transition hover:scale-105">
                        ▶
                      </span>
                      <span className="relative z-10 rounded-full bg-black/60 px-3.5 py-1 text-sm font-medium text-white backdrop-blur-sm">
                        Xem video sản phẩm
                      </span>
                    </button>
                  )}
                </div>
              );
            }

            return (
              <div key={`${item.src}-${index}`} className="relative h-full w-full shrink-0">
                <Image
                  src={item.src}
                  alt={item.alt || title}
                  unoptimized
                  fill
                  priority={index === 0}
                  sizes="(max-width: 768px) 100vw, 50vw"
                  className="object-contain"
                />
              </div>
            );
          })}
        </div>

        {count > 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Ảnh trước"
              className="absolute left-2 top-[42%] flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-line/80 bg-white/90 text-xl leading-none text-ink shadow-sm backdrop-blur-sm transition hover:bg-white focus:outline-none focus:ring-2 focus:ring-forest/40 md:left-2.5 md:top-1/2 md:h-9 md:w-9 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Ảnh tiếp theo"
              className="absolute right-2 top-[42%] flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-line/80 bg-white/90 text-xl leading-none text-ink shadow-sm backdrop-blur-sm transition hover:bg-white focus:outline-none focus:ring-2 focus:ring-forest/40 md:right-2.5 md:top-1/2 md:h-9 md:w-9 md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"
            >
              ›
            </button>

            {!isPlayingVideo && (
              <>
                <div className="absolute bottom-3 left-1/2 hidden -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1.5 backdrop-blur-sm md:flex">
                  {mediaItems.map((item, index) => {
                    const isActive = safeIndex === index;
                    return (
                      <button
                        key={index}
                        type="button"
                        onClick={() => setSelected(index)}
                        aria-label={
                          item.kind === "video" ? "Chuyển tới video" : `Chuyển tới ảnh ${index + 1}`
                        }
                        aria-pressed={isActive}
                        className={`h-2 rounded-full transition-all duration-300 ${
                          isActive ? "w-5 bg-forest" : "w-2 bg-white/80 hover:bg-white"
                        }`}
                      />
                    );
                  })}
                </div>

                <div
                  aria-label="Ảnh và video sản phẩm"
                  className="absolute inset-x-2 bottom-2 z-10 flex items-center justify-center md:hidden"
                >
                  <div className="flex max-w-full items-center gap-1.5 overflow-x-auto rounded-xl bg-black/35 p-1.5 shadow-sm backdrop-blur-md">
                    {mediaItems.map((item, index) => renderThumbButton(item, index, "overlay"))}
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>

      {count > 1 && (
        <div
          aria-label="Ảnh và video sản phẩm"
          className="hidden grid-cols-4 gap-2 md:grid md:grid-cols-5"
        >
          {mediaItems.map((item, index) => renderThumbButton(item, index, "grid"))}
        </div>
      )}
    </div>
  );
}
