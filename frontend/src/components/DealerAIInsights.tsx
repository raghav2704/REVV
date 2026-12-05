"use client";

import { useEffect, useState } from "react";

type ListingOption = {
  vehicle_id: number;
  year: number;
  make: string;
  model: string;
};

type Usage = { used: number; limit: number; remaining: number };

type PremiumStatus = {
  premium_active: boolean;
  plan: string | null;
  beta: boolean;
  payments_enabled: boolean;
  usage: Usage | null;
};

type Check = { label: string; ok: boolean; tip: string };

type Analysis = {
  vehicle_id: number;
  generated_at: string;
  cached: boolean;
  market: {
    comparison: string;
    comparable_count: number;
    position: string;
    median_price_nzd?: number;
    typical_price_range_nzd?: [number, number];
    your_price_percentile?: number;
    median_mileage_km?: number;
  };
  quality: { score: number; checks: Check[] };
  engagement: {
    views: number;
    views_last_7_days: number;
    watchers: number;
    offers: number;
    offers_awaiting_you: number;
    highest_open_offer_nzd: number | null;
    watch_rate_percent: number | null;
  };
  ai: {
    headline: string;
    pricing_summary: string;
    strengths: string[];
    improvements: { title: string; detail: string; impact: "high" | "medium" | "low" }[];
    buyer_questions: string[];
  } | null;
  ai_status: "ok" | "unavailable" | "limit_reached";
  notes: string[];
  usage: Usage;
};

const money = (value: number) =>
  new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", maximumFractionDigits: 0 }).format(value);

const POSITION: Record<string, string> = {
  below_typical: "Priced below similar listings",
  within_typical: "Priced in line with similar listings",
  above_typical: "Priced above similar listings",
  not_enough_data: "Not enough similar listings to compare yet",
};

async function readError(response: Response) {
  const data = await response.json().catch(() => null);
  if (response.status === 401) return "Please sign in again.";
  if (response.status === 429) return "Too many requests. Wait a minute and try again.";
  return typeof data?.detail === "string" ? data.detail : `Request failed (${response.status})`;
}

export default function DealerAIInsights({ listings }: { listings: ListingOption[] }) {
  const [status, setStatus] = useState<PremiumStatus | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [result, setResult] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/v1/dealer/premium/status", { credentials: "include", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  const selected = chosen ?? listings[0]?.vehicle_id ?? null;
  // Only show an analysis that belongs to the listing currently selected.
  const analysis = result && result.vehicle_id === selected ? result : null;

  useEffect(() => {
    if (!status?.premium_active || selected === null) return;
    fetch(`/api/v1/dealer/listings/${selected}/ai-analysis`, { credentials: "include", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => data && setResult(data))
      .catch(() => undefined);
  }, [selected, status?.premium_active]);

  async function runAnalysis() {
    if (selected === null) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/v1/dealer/listings/${selected}/ai-analysis`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error(await readError(response));
      const data: Analysis = await response.json();
      setResult(data);
      setStatus((current) => (current ? { ...current, usage: data.usage } : current));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Analysis failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!status) return null;

  return (
    <section className="mt-9 rounded-2xl border border-amber-400/25 bg-[#111E32] p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
            Premium · AI listing analysis {status.beta && <span className="ml-1 rounded bg-amber-300/15 px-2 py-0.5">Beta</span>}
          </p>
          <h2 className="mt-2 text-2xl font-black">How can this listing sell faster?</h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            Compares your price with similar REVV listings, checks listing quality and engagement, then gives
            AI-written suggestions based only on those figures.
          </p>
        </div>
        {status.premium_active && status.usage && (
          <p className="text-xs text-slate-400">
            {status.usage.remaining} of {status.usage.limit} AI analyses left today
          </p>
        )}
      </div>

      {!status.premium_active ? (
        <div className="mt-6 rounded-xl border border-white/10 bg-white/5 p-5 text-sm">
          <p className="font-bold text-white">Premium AI analysis is invite-only during the beta.</p>
          <p className="mt-2 text-slate-400">
            Beta dealers get it free. It will become a paid premium service after the beta. Contact the REVV team
            to request access.
          </p>
        </div>
      ) : listings.length === 0 ? (
        <p className="mt-6 text-sm text-slate-400">Create a listing to analyse it.</p>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm">
              <span className="font-semibold text-slate-300">Listing</span>
              <select
                className="min-h-11 rounded-lg border border-white/20 bg-[#0b1321] px-3 text-white"
                value={selected ?? ""}
                onChange={(event) => {
                  setChosen(Number(event.target.value));
                  setError("");
                }}
              >
                {listings.map((listing) => (
                  <option key={listing.vehicle_id} value={listing.vehicle_id}>
                    {listing.year} {listing.make} {listing.model}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={runAnalysis}
              disabled={busy}
              className="min-h-11 rounded-lg bg-amber-300 px-5 font-bold text-[#0b1321] disabled:opacity-50"
            >
              {busy ? "Analysing…" : analysis ? "Re-analyse" : "Analyse with AI"}
            </button>
          </div>

          {error && <p className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm">{error}</p>}

          {analysis && (
            <div className="mt-6 grid gap-4 lg:grid-cols-3">
              <div className="rounded-xl border border-white/10 bg-white/5 p-5 lg:col-span-2">
                {analysis.ai ? (
                  <>
                    <p className="text-lg font-bold text-white">{analysis.ai.headline}</p>
                    <p className="mt-2 text-sm text-slate-300">{analysis.ai.pricing_summary}</p>
                    {analysis.ai.improvements.length > 0 && (
                      <>
                        <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-slate-400">Do next</h3>
                        <ol className="mt-2 grid gap-3">
                          {analysis.ai.improvements.map((item, index) => (
                            <li key={index} className="text-sm">
                              <span className="font-bold text-white">{item.title}</span>{" "}
                              <span className="ml-1 rounded bg-white/10 px-1.5 py-0.5 text-xs text-slate-300">{item.impact} impact</span>
                              <p className="mt-1 text-slate-400">{item.detail}</p>
                            </li>
                          ))}
                        </ol>
                      </>
                    )}
                    {analysis.ai.strengths.length > 0 && (
                      <>
                        <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-slate-400">Working well</h3>
                        <ul className="mt-2 list-disc pl-5 text-sm text-slate-300">
                          {analysis.ai.strengths.map((item, index) => <li key={index}>{item}</li>)}
                        </ul>
                      </>
                    )}
                    {analysis.ai.buyer_questions.length > 0 && (
                      <>
                        <h3 className="mt-5 text-sm font-extrabold uppercase tracking-wide text-slate-400">Answer in your listing</h3>
                        <ul className="mt-2 list-disc pl-5 text-sm text-slate-300">
                          {analysis.ai.buyer_questions.map((item, index) => <li key={index}>{item}</li>)}
                        </ul>
                      </>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-slate-300">AI advice isn&apos;t available for this run. The figures are still accurate.</p>
                )}
                {analysis.notes.map((note, index) => (
                  <p key={index} className="mt-4 text-xs text-slate-500">{note}</p>
                ))}
              </div>

              <div className="grid gap-4">
                <div className="rounded-xl border border-white/10 bg-white/5 p-5 text-sm">
                  <h3 className="font-bold text-white">Price check</h3>
                  <p className="mt-1 text-slate-300">{POSITION[analysis.market.position] ?? analysis.market.position}</p>
                  {analysis.market.typical_price_range_nzd && (
                    <p className="mt-2 text-slate-400">
                      Typical: {money(analysis.market.typical_price_range_nzd[0])}–{money(analysis.market.typical_price_range_nzd[1])}
                      {" "}(median {money(analysis.market.median_price_nzd ?? 0)})
                    </p>
                  )}
                  <p className="mt-2 text-xs text-slate-500">
                    {analysis.market.comparable_count} similar active REVV listings compared.
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-5 text-sm">
                  <h3 className="font-bold text-white">Listing quality: {analysis.quality.score}/100</h3>
                  <ul className="mt-2 grid gap-2">
                    {analysis.quality.checks.map((check) => (
                      <li key={check.label} title={check.tip}>
                        <span className={check.ok ? "text-emerald-400" : "text-amber-300"}>{check.ok ? "✓" : "!"}</span>{" "}
                        <span className="text-slate-300">{check.label}</span>
                        {!check.ok && <p className="ml-4 text-xs text-slate-500">{check.tip}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 p-5 text-sm text-slate-300">
                  <h3 className="font-bold text-white">Engagement</h3>
                  <p className="mt-1">{analysis.engagement.views} views ({analysis.engagement.views_last_7_days} this week)</p>
                  <p>{analysis.engagement.watchers} watching · {analysis.engagement.offers} offers</p>
                  {analysis.engagement.highest_open_offer_nzd !== null && (
                    <p>Highest open offer: {money(analysis.engagement.highest_open_offer_nzd)}</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
