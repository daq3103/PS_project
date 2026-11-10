"use client";
import { PageStatus } from "@/components/PageStatus";
export default function ErrorPage({ reset }: { reset: () => void }) { return <PageStatus error reset={reset} admin />; }
