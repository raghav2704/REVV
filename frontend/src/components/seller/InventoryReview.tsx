"use client";

import Link from "next/link";
import { useState } from "react";
import { money, postJson } from "@/lib/api";

type Recommendation = {
  vehicle_id: number;
  title: string;
  is_demo: boolean;
  price_nzd: number;
  action: "respond_offer" | "reprice" | "fix_listing" | "hold" | "monitor";
  action_label: string;
  score: number;
  suggested_price_nzd: number | null;
  reasons: string[];
};

type ReviewResult = {
  recommendations: Recommendation[];
  briefing: string;
  provider: "claude" | "rules";
  notice: string | null;
  summary: { active_listings: number; by_action: Record<Recommendation["action"], number> };
  disclaimer: string;
};

/* Status-like action chips: each pairs an icon + label with colour, never colour alone. */
const ACTION_STYLE: Record<Recommendation["action"], { icon: string; className: string }> = {
  respond_offer: { icon: "!", className: "border-rose-400/40 text-rose-200" },
  reprice: { icon: "$", className: "border-amber-400/40 text-amber-200" },
  fix_listing: { icon: "✎", className: "border-cyan-400/40 text-cyan-200" },
  hold: { icon: "=", className: "border-emerald-400/40 text-emerald-200" },
  monitor: { icon: "·", className: "border-white/15 text-slate-300" },
};

export default function InventoryReview({
  onFocusListing,
  onOpenPricing,
}: {
  onFocusListing: (vehicleId: number) => void;
  onOpenPricing: (vehicleId: number) => void;
}) {
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);

  async function run() {
    setState("loading");
    setError("");
    try {
      setResult(await postJson<ReviewResult>("/api/v1/seller/inventory-review"));
      setState("idle");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't run the review.");
      setState("error");
    }
  }

  const actionable = result?.recommendations.filter((rec) => rec.action !== "monitor") ?? [];
  const shown = showAll ? (result?.recommendations ?? []) : actionable.slice(0, 4);

  return (
    <section className="revv-card relative overflow-hidden rounded-3xl p-5 sm:p-6" aria-labelledby="ai-review-heading">
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full bg-blue-500/10 blur-3xl" />
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <p className="revv-eyebrow">REVV AI · Inventory review</p>
          <h2 id="ai-review-heading" className="mt-2 text-lg font-semibold">
            Which cars need attention, and why
          </h2>
          <p className="mt-1 text-sm leading-6 text-slate-400">
            Reads every active listing&apos;s views, watchers, enquiries, offers, days listed and price position, then suggests
            what to reprice, fix or hold. Every suggestion shows the figures behind it.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void run()}
          disabled={state === "loading"}
          className="min-h-11 shrink-0 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
        >
          {state === "loading" ? "Reviewing…" : result ? "Run again" : "Review my inventory"}
        </button>
      </div>

      {state === "error" && (
        <p role="alert" className="relative mt-4 text-sm text-red-200">
          {error}
        </p>
      )}

      {result && (
        <div className="relative mt-5" aria-live="polite">
          <div className="rounded-2xl border border-blue-400/20 bg-blue-500/[0.06] p-4">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-blue-200">
              <span>Briefing</span>
              <span className="rounded-full border border-blue-300/30 px-2 py-0.5 normal-case tracking-normal">
                {result.provider === "claude" ? "Written by Claude from your figures" : "Rules-based summary"}
              </span>
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-100">{result.briefing}</p>
            {result.notice && <p className="mt-2 text-xs text-amber-200">{result.notice}</p>}
          </div>

          {shown.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">Nothing needs action right now.</p>
          ) : (
            <ul className="mt-4 grid gap-3 lg:grid-cols-2">
              {shown.map((rec) => {
                const style = ACTION_STYLE[rec.action];
                return (
                  <li key={rec.vehicle_id} className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-white">
                          {rec.title}
                          {rec.is_demo && <span className="ml-2 text-[10px] font-bold text-amber-300">DEMO</span>}
                        </p>
                        <p className="text-xs text-slate-400 tabular">Listed at {money(rec.price_nzd)}</p>
                      </div>
                      <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${style.className}`}>
                        <span aria-hidden="true">{style.icon}</span>
                        {rec.action_label}
                      </span>
                    </div>
                    <ul className="mt-3 space-y-1.5 text-[13px] leading-5 text-slate-300">
                      {rec.reasons.map((reason) => (
                        <li key={reason} className="flex gap-2">
                          <span aria-hidden="true" className="mt-2 h-1 w-1 shrink-0 rounded-full bg-slate-500" />
                          {reason}
                        </li>
                      ))}
                    </ul>
                    {rec.suggested_price_nzd && (
                      <p className="mt-3 text-xs text-slate-300">
                        Estimate suggests trying around <span className="font-semibold text-white tabular">{money(rec.suggested_price_nzd)}</span>
                        <span className="text-slate-500"> (top of the comparable range)</span>
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => onFocusListing(rec.vehicle_id)}
                        className="min-h-9 rounded-lg border border-white/10 px-3 text-xs font-semibold text-slate-200 hover:border-blue-400/40 hover:text-white"
                      >
                        See its charts
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenPricing(rec.vehicle_id)}
                        className="min-h-9 rounded-lg border border-white/10 px-3 text-xs font-semibold text-slate-200 hover:border-blue-400/40 hover:text-white"
                      >
                        Price guidance
                      </button>
                      {rec.action === "respond_offer" ? (
                        <Link href="/offers" className="inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold text-blue-300 hover:text-white">
                          Open Deal Room →
                        </Link>
                      ) : (
                        <Link
                          href={`/my-listings/${rec.vehicle_id}/edit`}
                          className="inline-flex min-h-9 items-center rounded-lg px-3 text-xs font-semibold text-blue-300 hover:text-white"
                        >
                          Edit listing →
                        </Link>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {result.recommendations.length > actionable.slice(0, 4).length && (
            <button
              type="button"
              onClick={() => setShowAll((value) => !value)}
              className="mt-3 min-h-9 text-xs font-semibold text-slate-400 hover:text-white"
            >
              {showAll ? "Show only what needs action" : `Show all ${result.recommendations.length} active listings`}
            </button>
          )}
          <p className="mt-3 text-xs leading-5 text-slate-500">{result.disclaimer}</p>
        </div>
      )}
    </section>
  );
}
