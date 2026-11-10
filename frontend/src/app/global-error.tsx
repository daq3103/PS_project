"use client";
import { PageStatus } from "@/components/PageStatus";
import { StorefrontShell } from "@/components/StorefrontShell";
export default function GlobalError({ reset }: { reset: () => void }) {
  return <html lang="vi"><body className="flex min-h-screen flex-col font-sans"><StorefrontShell><PageStatus error reset={reset} /></StorefrontShell></body></html>;
}
