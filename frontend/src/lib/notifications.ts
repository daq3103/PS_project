export type NoticeTone = "success" | "error" | "info";
export type Notice = {id: string; tone: NoticeTone; message: string; expiresAt: number; key?: string};
export const NOTICE_EVENT = "pethome:notice";
const STORAGE_KEY = "pethome_action_notices_v1";
let memory: Notice[] = [];

function valid(value: unknown): value is Notice {
  if (!value || typeof value !== "object") return false;
  const n = value as Notice;
  return typeof n.id === "string" && typeof n.message === "string" && n.message.length <= 400
    && ["success", "error", "info"].includes(n.tone) && Number.isFinite(n.expiresAt)
    && n.expiresAt > Date.now() && n.expiresAt <= Date.now() + 15000;
}
export function activeNotices(): Notice[] {
  if (typeof window === "undefined") return [];
  let stored: Notice[] = [];
  try { const value: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "[]"); if (Array.isArray(value)) stored = value.filter(valid); } catch { /* Storage may be blocked. */ }
  memory = [...new Map([...stored, ...memory.filter(valid)].map(n => [n.id, n])).values()].slice(-3);
  return memory;
}
function save() {
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memory)); } catch { /* In-memory feedback still works. */ }
  window.dispatchEvent(new Event(NOTICE_EVENT));
}
export function notify(message: string, tone: NoticeTone = "success", key?: string) {
  if (typeof window === "undefined" || !message.trim()) return;
  const now = Date.now();
  const current = activeNotices();
  const duplicate = current.find(n => key ? n.key === key : n.tone === tone && n.message === message);
  const item: Notice = {id: duplicate?.id ?? crypto.randomUUID(), tone, message: message.trim().slice(0, 400),
    expiresAt: now + (tone === "error" ? 10000 : 6500), key};
  memory = [...current.filter(n => n.id !== item.id), item].slice(-3);
  save();
}
export function dismissNotice(id: string) {
  memory = activeNotices().filter(n => n.id !== id);
  save();
}

export function dismissNoticeByKey(key: string) {
  if (typeof window === "undefined") return;
  const current = activeNotices();
  if (!current.some(n => n.key === key)) return;
  memory = current.filter(n => n.key !== key);
  save();
}
