"use client";

import { useEffect } from "react";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("REVV page error:", error);
  }, [error]);

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl items-center px-5 py-16 text-white">
      <div role="alert" className="revv-card w-full rounded-3xl">
        <EmptyState
          title="Something stalled"
          detail="This page couldn’t load. Check your connection and try again."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <button type="button" onClick={() => retry()} className="revv-btn-primary inline-flex min-h-11 items-center rounded-xl px-5 text-sm font-semibold">
                Try again
              </button>
              <Link href="/" className="revv-glass inline-flex min-h-11 items-center rounded-xl px-5 text-sm font-semibold text-slate-100 transition hover:border-blue-400/50">
                Back to REVV
              </Link>
            </div>
          }
        />
      </div>
    </main>
  );
}
