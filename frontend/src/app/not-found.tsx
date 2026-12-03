import type { Metadata } from "next";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";

export const metadata: Metadata = { title: "Page not found | REVV" };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-xl items-center px-5 py-16 text-white">
      <div className="revv-card w-full rounded-3xl">
        <EmptyState
          title="This road doesn’t go anywhere"
          detail="The page or listing you were looking for isn’t here. It may have been sold, removed or never existed."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link href="/#explore" className="revv-btn-primary inline-flex min-h-11 items-center rounded-xl px-5 text-sm font-semibold">
                Explore cars
              </Link>
              <Link href="/ai-car-finder" className="revv-glass inline-flex min-h-11 items-center rounded-xl px-5 text-sm font-semibold text-slate-100 transition hover:border-blue-400/50">
                Smart Car Finder
              </Link>
            </div>
          }
        />
      </div>
    </main>
  );
}
