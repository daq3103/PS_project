"use client";

import { useEffect, useRef } from "react";

/** One request at a time, paused in hidden tabs, refreshed immediately on return. */
export function useVisiblePolling(key: string, enabled: boolean, intervalMs: number,
  task: (isCurrent: () => boolean) => Promise<void>) {
  const latestTask = useRef(task);
  latestTask.current = task;
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let running = false;
    let refreshPending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const isCurrent = () => !disposed;
    const isVisible = () => document.visibilityState !== "hidden";
    async function run() {
      if (disposed || !isVisible()) return;
      if (running) { refreshPending = true; return; }
      clearTimeout(timer);
      running = true;
      try { await latestTask.current(isCurrent); }
      catch { /* Keep the last verified state; network errors are not payment results. */ }
      finally {
        running = false;
        if (!disposed && isVisible()) {
          const delay = refreshPending ? 0 : intervalMs;
          refreshPending = false;
          timer = setTimeout(run, delay);
        }
      }
    }
    function resume() {
      clearTimeout(timer);
      if (isVisible()) void run();
    }
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("online", resume);
    void run();
    return () => {
      disposed = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("online", resume);
    };
  }, [key, enabled, intervalMs]);
}
