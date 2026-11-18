"use client";

import { useEffect, useState } from "react";
import { activeNotices, dismissNotice, NOTICE_EVENT, notify, type Notice } from "@/lib/notifications";

export function NotificationCenter() {
  const [items, setItems] = useState<Notice[]>([]);
  useEffect(() => {
    const refresh = () => setItems([...activeNotices()]);
    refresh();
    window.addEventListener(NOTICE_EVENT, refresh);
    // Native forms also receive a Vietnamese summary when browser validation blocks submission.
    let invalid: string[] = [];
    let frame = 0;
    function onInvalid(event: Event) {
      const input = event.target;
      if (!(input instanceof HTMLInputElement || input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement)) return;
      const label = input.getAttribute("aria-label") || input.labels?.[0]?.textContent?.trim() || input.name || "Thông tin";
      invalid.push(label.slice(0, 100));
      if (!frame) frame = requestAnimationFrame(() => {
        notify(`Vui lòng kiểm tra thông tin: ${[...new Set(invalid)].slice(0, 3).join(", ")}.`, "error", "form-validation");
        invalid = []; frame = 0;
      });
    }
    document.addEventListener("invalid", onInvalid, true);
    return () => { window.removeEventListener(NOTICE_EVENT, refresh); document.removeEventListener("invalid", onInvalid, true); cancelAnimationFrame(frame); };
  }, []);
  useEffect(() => {
    const timers = items.map(item => setTimeout(() => dismissNotice(item.id), Math.max(0, item.expiresAt - Date.now())));
    return () => timers.forEach(clearTimeout);
  }, [items]);
  return <section className="app-notifications" aria-label="Thông báo thao tác">
    {items.map(item => <div key={item.id} className={`app-notice app-notice-${item.tone}`} role={item.tone === "error" ? "alert" : "status"} aria-atomic="true">
      <span className="app-notice-icon" aria-hidden="true">{item.tone === "success" ? "✓" : item.tone === "error" ? "!" : "i"}</span>
      <div className="app-notice-copy"><p className="app-notice-title">{item.tone === "success" ? "Thành công" : item.tone === "error" ? "Cần kiểm tra" : "Thông tin"}</p><p>{item.message}</p></div>
      <button type="button" className="app-notice-close" aria-label="Đóng thông báo" onClick={() => dismissNotice(item.id)}>×</button>
    </div>)}
  </section>;
}
