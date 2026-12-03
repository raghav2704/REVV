import type { ReactNode } from "react";

/* Shared layout for the privacy policy and terms. */
export default function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  const reviewed = process.env.REVV_LEGAL_REVIEWED === "1";
  return (
    <main className="min-h-screen px-5 py-14 text-white sm:px-8">
      <article className="mx-auto max-w-3xl">
        <p className="text-[10px] font-bold uppercase tracking-[.22em] text-blue-400">REVV</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-slate-400">Last updated {updated}</p>
        {!reviewed && (
          <p role="note" className="mt-6 rounded-xl border border-amber-300/30 bg-amber-300/10 p-4 text-sm text-amber-100">
            Draft for the private beta. This text is being reviewed and may change before REVV opens publicly.
          </p>
        )}
        <div className="revv-legal mt-8 space-y-6 text-[15px] leading-7 text-slate-300">{children}</div>
      </article>
    </main>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold text-white">{title}</h2>
      {children}
    </section>
  );
}
