import type { ReactNode } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

export function StorefrontShell({ children }: { children: ReactNode }) {
  return <><SiteHeader /><main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 md:px-6 md:py-10">{children}</main><SiteFooter /></>;
}
