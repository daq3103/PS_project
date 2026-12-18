"use client";

import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { notify } from "@/lib/notifications";
import { ProductVideo } from "@/components/ProductVideo";

export function ProductVideoEditor({
  productId,
  title,
  videoUrl,
  onChange,
  onBusy,
  onInsert,
  inserted = false,
  heading,
  slot = "description",
}: {
  productId: string;
  title: string;
  videoUrl: string | null;
  onChange: (url: string | null) => void;
  onBusy: (busy: boolean) => void;
  onInsert?: () => void;
  inserted?: boolean;
  heading?: string;
  slot?: "description" | "gallery";
}) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [limit, setLimit] = useState(100_000_000);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    api.productVideoStatus(productId, slot).then(status => {
      if (mounted.current) { setAvailable(status.upload_available); setLimit(status.max_bytes); }
    }).catch(err => {
      if (!mounted.current) return;
      if (err instanceof ApiError && err.status === 404) {
        setAvailable(false);
        setError("Phần video tùy chọn — chưa bật trên máy chủ. Bạn vẫn lưu sản phẩm bình thường, không cần video.");
        return;
      }
      if (err instanceof ApiError && err.status === 503) {
        setAvailable(false);
        setError("Chưa cấu hình kho video (R2). Bỏ qua phần này vẫn lưu được sản phẩm.");
        return;
      }
      setError(err instanceof Error ? err.message : "Không tải được thông tin video.");
    });
    return () => { mounted.current = false; xhrRef.current?.abort(); };
  }, [productId, slot]);

  async function upload(file: File) {
    setError(""); setMessage("");
    if (!file.name.toLowerCase().endsWith(".mp4") || (file.type && file.type !== "video/mp4")) {
      setError("Chỉ nhận video MP4. Nên xuất video H.264/AAC để dễ xem trên điện thoại."); notify("Chỉ nhận video MP4.", "error"); return;
    }
    if (!file.size || file.size > limit) { setError("Video cần có dung lượng từ 1 byte đến 100 MB."); notify("Video cần có dung lượng từ 1 byte đến 100 MB.", "error"); return; }
    setBusy(true); onBusy(true); setProgress(0);
    try {
      const ticket = await api.startProductVideo(productId, file.size);
      if (!mounted.current) return;
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest(); xhrRef.current = xhr;
        xhr.open("PUT", ticket.upload_url);
        xhr.setRequestHeader("Content-Type", "video/mp4");
        xhr.timeout = 25 * 60 * 1000;
        xhr.upload.onprogress = event => { if (event.lengthComputable && mounted.current) setProgress(Math.round(event.loaded * 100 / event.total)); };
        xhr.onload = () => xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("Không tải được video. Hãy thử lại hoặc kiểm tra cấu hình kho lưu trữ."));
        xhr.onerror = () => reject(new Error("Kết nối tải video bị gián đoạn. Hãy thử lại."));
        xhr.ontimeout = () => reject(new Error("Tải video quá lâu. Hãy thử lại với kết nối ổn định hơn."));
        xhr.onabort = () => reject(new Error("Đã dừng tải video."));
        xhr.send(file);
      });
      if (!mounted.current) return;
      const result = await api.completeProductVideo(productId, ticket.upload_id, slot);
      if (mounted.current) { onChange(result.video_url); setMessage("Đã lưu video sản phẩm."); }
    } catch (err) {
      if (mounted.current) {
        const message = err instanceof Error ? err.message : "Tải video thất bại.";
        setError(message);
        if (!(err instanceof ApiError)) notify(message, "error");
      }
    } finally {
      xhrRef.current = null;
      if (mounted.current) { setBusy(false); onBusy(false); if (inputRef.current) inputRef.current.value = ""; }
    }
  }

  async function remove() {
    setBusy(true); onBusy(true); setError(""); setMessage("");
    try { await api.deleteProductVideo(productId, slot); if (mounted.current) { onChange(null); setMessage("Đã xóa video sản phẩm."); } }
    catch (err) { if (mounted.current) setError(err instanceof Error ? err.message : "Không xóa được video."); }
    finally { if (mounted.current) { setBusy(false); onBusy(false); } }
  }

  return <div className="space-y-3 rounded-lg border border-line p-3 text-sm" aria-busy={busy}>
    <p className="font-medium text-forest">{heading ?? (onInsert ? "Video trong mô tả" : "Video sản phẩm")}</p>
    <p className="text-ink-muted">
      {onInsert
        ? "Một video MP4, tối đa 100 MB. Khách bấm xem mới tải video. Nên dùng video ngắn, nén H.264/AAC."
        : "Một video MP4, tối đa 100 MB. Video sẽ hiển thị ngay trong thanh trượt ảnh trên trang sản phẩm (khách bấm phát mới tải)."}
    </p>
    {available === false && <p className="text-ink-muted">Chưa bật tải video. Cần cấu hình kho lưu trữ R2 trên máy chủ.</p>}
    <label className="block">
      <span className="mb-1 block">{videoUrl ? "Thay video" : "Tải video lên"}</span>
      <input ref={inputRef} type="file" accept="video/mp4,.mp4" disabled={busy || available !== true}
        onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); }}
        className="block w-full min-w-0 rounded border border-line p-2 disabled:opacity-50" />
    </label>
    {busy && <div role="status" aria-live="polite">
      <p>{progress < 100 ? `Đang tải video: ${progress}%` : "Đang kiểm tra và lưu video…"}</p>
      <progress max={100} value={progress} className="mt-1 w-full" />
      <p className="mt-1 text-xs text-ink-muted">Giữ cửa sổ này mở cho đến khi hoàn tất.</p>
    </div>}
    {videoUrl && <>
      <ProductVideo key={videoUrl} src={videoUrl} title={title} />
      <div className="flex flex-wrap gap-3">
        {onInsert && (
          <button type="button" disabled={busy || inserted} onClick={onInsert} className="rounded-full border border-forest px-3 py-2 text-forest disabled:opacity-50">{inserted ? "Đã chèn vào nội dung" : "Chèn tại con trỏ trong mô tả"}</button>
        )}
        <button type="button" disabled={busy} onClick={() => void remove()} className="rounded-full border border-line px-3 py-2 text-danger disabled:opacity-50">Xóa video</button>
      </div>
    </>}
    <p className="text-xs text-ink-muted">
      {onInsert
        ? "Tải, thay hoặc xóa video được lưu ngay. Dấu [video] xác định vị trí phát trong mô tả; không chèn thì video nằm đầu mô tả. Bấm Lưu thông tin để lưu vị trí."
        : "Tải, thay hoặc xóa video được lưu ngay lập tức, không cần bấm Lưu hình ảnh."}
    </p>
    {error && <p role="alert" className="text-danger">{error}</p>}
    {message && <p role="status" className="text-forest">{message}</p>}
  </div>;
}
