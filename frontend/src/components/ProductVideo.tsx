"use client";

import { useState } from "react";

export function ProductVideo({ src, title }: { src: string; title: string }) {
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const previewSrc = src.includes("#") ? src : `${src}#t=0.1`;

  return (
    <div className="my-4 max-w-2xl overflow-hidden rounded-xl border border-line bg-black/90">
      {playing ? (
        <>
          <video
            src={src}
            controls
            autoPlay
            playsInline
            preload="metadata"
            aria-label={`Video ${title}`}
            onError={() => setFailed(true)}
            className="aspect-video max-h-[480px] w-full bg-black object-contain"
          >
            Trình duyệt chưa hỗ trợ phát video.
          </video>
          {failed && (
            <p role="alert" className="bg-surface p-3 text-sm text-danger">
              Không phát được video. Vui lòng thử lại sau hoặc kiểm tra định dạng MP4.
            </p>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          aria-label={`Phát video ${title}`}
          className="group relative block aspect-video w-full overflow-hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-forest"
        >
          <video
            src={previewSrc}
            muted
            playsInline
            preload="metadata"
            aria-hidden="true"
            className="pointer-events-none h-full w-full object-contain opacity-85"
          />
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/25 transition group-hover:bg-black/35">
            <span
              aria-hidden="true"
              className="flex h-14 w-14 items-center justify-center rounded-full bg-forest text-xl text-white shadow-lg transition group-hover:scale-105"
            >
              ▶
            </span>
            <span className="rounded-full bg-black/60 px-3.5 py-1 text-sm font-medium text-white backdrop-blur-sm">
              Xem video sản phẩm
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
