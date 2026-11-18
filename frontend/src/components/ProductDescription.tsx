import { ProductVideo } from "./ProductVideo";

export const VIDEO_MARKER = "[video]";

export function ProductDescription({description, videoUrl, title}: {description: string | null; videoUrl?: string | null; title: string}) {
  const content = description ?? "";
  const position = content.indexOf(VIDEO_MARKER);
  const before = position < 0 ? content : content.slice(0, position);
  const after = position < 0 ? "" : content.slice(position + VIDEO_MARKER.length).replaceAll(VIDEO_MARKER, "");
  return <div className="space-y-3 text-sm leading-relaxed text-ink-muted">
    {before && <p className="whitespace-pre-wrap break-words">{before}</p>}
    {videoUrl && <ProductVideo key={videoUrl} src={videoUrl} title={title} />}
    {after && <p className="whitespace-pre-wrap break-words">{after}</p>}
  </div>;
}
