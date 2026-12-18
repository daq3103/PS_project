"use client";

import { useEffect, useRef, useState } from "react";
import { ProductVideo } from "./ProductVideo";

export const VIDEO_MARKER = "[video]";

export function ProductDescription({
  description,
  videoUrl,
  title,
  collapsible = true,
}: {
  description: string | null;
  videoUrl?: string | null;
  title: string;
  collapsible?: boolean;
}) {
  const content = description ?? "";
  const position = content.indexOf(VIDEO_MARKER);
  const before = position < 0 ? "" : content.slice(0, position);
  const after =
    position < 0
      ? content
      : content.slice(position + VIDEO_MARKER.length).replaceAll(VIDEO_MARKER, "");

  const hasBefore = Boolean(before.trim());
  const hasAfter = Boolean(after.trim());

  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const clampRef = useRef<HTMLParagraphElement | null>(null);

  const isCollapsed = collapsible && !expanded;
  const clampBefore = isCollapsed && hasBefore;
  const clampAfter = isCollapsed && !hasBefore && hasAfter;
  const showAfter = hasAfter && (!isCollapsed || !hasBefore);

  useEffect(() => {
    if (!isCollapsed) return;
    const el = clampRef.current;
    if (!el) {
      setIsOverflowing(false);
      return;
    }

    const measure = () => {
      setIsOverflowing(el.scrollHeight > el.clientHeight + 2);
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isCollapsed, before, after]);

  const showToggle =
    collapsible && (isOverflowing || (hasBefore && hasAfter) || expanded);

  return (
    <div className="space-y-3 text-sm leading-relaxed text-ink-muted">
      {hasBefore && (
        <p
          ref={clampBefore ? clampRef : undefined}
          className={`whitespace-pre-wrap break-words ${clampBefore ? "line-clamp-3" : ""}`}
        >
          {before}
        </p>
      )}
      {videoUrl && <ProductVideo key={videoUrl} src={videoUrl} title={title} />}
      {showAfter && (
        <p
          ref={clampAfter ? clampRef : undefined}
          className={`whitespace-pre-wrap break-words ${clampAfter ? "line-clamp-3" : ""}`}
        >
          {after}
        </p>
      )}
      {showToggle && (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-1 text-sm font-medium text-forest hover:underline"
        >
          {expanded ? "Thu gọn" : "Xem thêm"}
        </button>
      )}
    </div>
  );
}
