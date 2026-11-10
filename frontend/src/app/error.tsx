"use client";
import { PageStatus } from "@/components/PageStatus";
import { StorefrontShell } from "@/components/StorefrontShell";
export default function ErrorPage({ reset }: { reset: () => void }) { return <StorefrontShell><PageStatus error reset={reset} /></StorefrontShell>; }
