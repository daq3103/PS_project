"use client";

import { useState } from "react";

/** No video element or video network request exists until the visitor presses play. */
export function ProductVideo({src, title}: {src: string; title: string}) {
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  return <div className="my-4 overflow-hidden rounded-lg border border-line bg-forest/5">
    {playing ? <>
      <video src={src} controls autoPlay playsInline preload="none" aria-label={`Video ${title}`}
        onError={() => setFailed(true)} className="aspect-video max-h-[480px] w-full bg-black object-contain">
        Trình duyệt chưa hỗ trợ phát video.
      </video>
      {failed && <p role="alert" className="p-3 text-sm text-danger">Không phát được video. Vui lòng thử lại sau hoặc kiểm tra định dạng MP4.</p>}
    </> : <button type="button" onClick={() => setPlaying(true)}
      className="flex aspect-video w-full flex-col items-center justify-center gap-3 p-4 text-forest transition hover:bg-forest/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-forest"
      aria-label={`Phát video ${title}`}>
      <span aria-hidden="true" className="flex h-14 w-14 items-center justify-center rounded-full bg-forest text-xl text-white">▶</span>
      <span className="text-sm font-medium">Xem video sản phẩm</span>
    </button>}
  </div>;
}
