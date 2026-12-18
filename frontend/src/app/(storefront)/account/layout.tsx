import type { ReactNode } from "react";
export const dynamic = "force-dynamic";
export default function PrivateLayout({children}: {children: ReactNode}) { return <div className="mx-auto min-w-0 max-w-6xl rounded-2xl border border-line bg-surface/70 p-4 shadow-sm sm:p-7">{children}</div>; }
