"use client";

import { useState } from "react";
import { postJson } from "@/lib/api";

type Row = { vehicle_id: number; title: string; is_demo: boolean; value: number; display: string };
type Answer = {
  answer: string;
  provider: "claude" | "rules";
  notice: string | null;
  intent: string | null;
  metric: string | null;
  rows: Row[];
  highlight_vehicle_ids: number[];
  examples: string[];
};

const STARTERS = [
  "Which car has the most views this week?",
  "Which listings are priced above the market?",
  "What has been listed the longest?",
  "Which cars have no enquiries?",
];

/* Ask your dashboard: a plain-English question about the seller's own figures.
   The answer is backed by a ranked bar list (direct labels, one series), and
   each bar opens that listing's charts. */
export default function DashboardAsk({ onFocusListing }: { onFocusListing: (vehicleId: number) => void }) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<(Answer & { q: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function ask(text: string) {
    const q = text.trim();
    if (q.length < 3 || busy) return;
    setBusy(true);
    setError("");
    try {
      const answer = await postJson<Answer>("/api/v1/seller/ask", { question: q });
      setResult({ ...answer, q });
      setQuestion("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't answer that.");
    } finally {
      setBusy(false);
    }
  }

  const max = Math.max(1, ...(result?.rows ?? []).map((row) => Math.abs(row.value)));
  const showRows = result !== null && result.rows.length > 0;
  // Counts and amounts get bars; descriptive rows (thin listings) are a plain list.
  const withBars = result?.intent !== "thin_listings";

  return (
    <section className="revv-card rounded-3xl p-5 sm:p-6" aria-labelledby="dashboard-ask-heading">
      <p className="revv-eyebrow">REVV AI · Ask your dashboard</p>
      <h2 id="dashboard-ask-heading" className="mt-2 text-lg font-semibold">
        Ask about your listings in plain English
      </h2>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
      >
        <label htmlFor="dashboard-ask" className="sr-only">
          Ask a question about your listing figures
        </label>
        <input
          id="dashboard-ask"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={300}
          placeholder="e.g. Which car gets the most watchers?"
          className="min-h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0a1220] px-3 text-sm text-white placeholder:text-slate-500 focus:border-blue-400/60 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || question.trim().length < 3}
          className="min-h-11 shrink-0 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
        >
          {busy ? "…" : "Ask"}
        </button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {STARTERS.map((starter) => (
          <button
            key={starter}
            type="button"
            onClick={() => void ask(starter)}
            disabled={busy}
            className="min-h-8 rounded-full border border-white/10 px-3 text-[11px] text-slate-300 hover:border-blue-400/40 hover:text-white disabled:opacity-60"
          >
            {starter}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-200">
          {error}
        </p>
      )}
      {result && (
        <div className="mt-5" aria-live="polite">
          <p className="text-xs text-slate-500">“{result.q}”</p>
          <p className="mt-1.5 text-sm leading-6 text-slate-100">{result.answer}</p>
          {result.notice && <p className="mt-1 text-xs text-amber-200">{result.notice}</p>}
          {showRows && (
            <ol className="mt-4 space-y-1.5" aria-label="Listings ranked for this question">
              {result.rows.map((row) => (
                <li key={row.vehicle_id}>
                  <button
                    type="button"
                    onClick={() => onFocusListing(row.vehicle_id)}
                    className="group grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-white/[0.03] focus-visible:ring-2 focus-visible:ring-blue-400/60"
                    aria-label={`${row.title}${row.is_demo ? " (demo)" : ""}: ${row.display}. Open its charts.`}
                  >
                    <span className="truncate text-xs text-slate-200">
                      {row.title}
                      {row.is_demo && <span className="ml-1.5 text-[10px] font-bold text-amber-300">DEMO</span>}
                    </span>
                    <span className="text-xs font-semibold text-white tabular">{row.display}</span>
                    {withBars && (
                      <span className="col-span-2 mt-1 h-2 rounded bg-white/[0.04]">
                        <span
                          className="block h-2 rounded bg-[#3987e5] transition-[width] duration-500 group-hover:brightness-110"
                          style={{ width: `${Math.max(2, (Math.abs(row.value) / max) * 100)}%` }}
                        />
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ol>
          )}
          {result.rows.length > 0 && <p className="mt-2 text-[11px] text-slate-500">Select a listing to open its charts.</p>}
          <p className="mt-2 text-[11px] text-slate-500">
            {result.provider === "claude" ? "Answered by Claude from your figures" : "Answered by REVV rules"} · your listings only
          </p>
        </div>
      )}
    </section>
  );
}
