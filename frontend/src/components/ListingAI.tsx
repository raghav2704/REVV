"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiError, money, postJson, request } from "@/lib/api";
import { DataTable, ORDINAL, TableToggle } from "@/components/charts/chartKit";

type AskAnswer = {
  answer: string;
  provider: "claude" | "rules";
  notice: string | null;
  fields_used: string[];
  not_recorded: string[];
  suggested_questions: string[];
  grounding: string;
};

type Cost = {
  km_per_year: number;
  years: number;
  energy_use: { unit: string; value: number };
  breakdown: { key: string; label: string; total_nzd: number; per_year_nzd: number }[];
  total_nzd: number;
  per_year_nzd: number;
  per_week_nzd: number;
  running_costs_per_year_nzd: number;
  cost_per_km_nzd: number;
  estimated_value_after_nzd: number;
  assumptions: string[];
  disclaimer: string;
};

const STARTERS = ["How many km has it done?", "Is the WOF current?", "Is it NZ New?", "Does it have service history?"];

function SignInPrompt() {
  return (
    <p className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-300">
      <Link href="/login" className="font-semibold text-blue-300 hover:text-white">
        Sign in
      </Link>{" "}
      to use REVV AI on this listing. It&apos;s free.
    </p>
  );
}

function AskPanel({ vehicleId }: { vehicleId: number }) {
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<{ q: string; a: AskAnswer }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; signIn: boolean } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  async function ask(text: string) {
    const q = text.trim();
    if (q.length < 3 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await postJson<AskAnswer>(`/api/v1/cars/${vehicleId}/ask`, { question: q });
      setHistory((items) => [...items.slice(-5), { q, a: answer }]);
      setQuestion("");
      requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
    } catch (err) {
      setError({ message: err instanceof Error ? err.message : "Couldn't answer that.", signIn: err instanceof ApiError && err.status === 401 });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {history.length === 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {STARTERS.map((starter) => (
            <button
              key={starter}
              type="button"
              onClick={() => void ask(starter)}
              disabled={busy}
              className="min-h-9 rounded-full border border-white/10 px-3 text-xs font-semibold text-slate-200 hover:border-blue-400/40 hover:text-white disabled:opacity-60"
            >
              {starter}
            </button>
          ))}
        </div>
      )}
      <div className="mt-4 space-y-4" aria-live="polite">
        {history.map(({ q, a }, index) => (
          <div key={index}>
            <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-blue-600/80 px-4 py-2 text-sm text-white">{q}</p>
            <div className="mt-2 max-w-[92%] rounded-2xl rounded-bl-md border border-white/10 bg-white/[0.03] px-4 py-3">
              <p className="text-sm leading-6 text-slate-100">{a.answer}</p>
              {a.notice && <p className="mt-1.5 text-xs text-amber-200">{a.notice}</p>}
              {a.suggested_questions.length > 0 && (
                <div className="mt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Ask the seller</p>
                  <ul className="mt-1 space-y-1 text-xs text-slate-300">
                    {a.suggested_questions.map((s) => (
                      <li key={s}>“{s}”</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="mt-2 text-[11px] text-slate-500">
                {a.provider === "claude" ? "Answered by Claude" : "Answered by REVV rules"} · listing details only
              </p>
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {error && (error.signIn ? <SignInPrompt /> : <p role="alert" className="mt-3 text-sm text-red-200">{error.message}</p>)}
      <form
        className="mt-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(question);
        }}
      >
        <label htmlFor={`ask-${vehicleId}`} className="sr-only">
          Ask a question about this car
        </label>
        <input
          id={`ask-${vehicleId}`}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          maxLength={300}
          placeholder="Ask about kms, WOF, fuel, seats…"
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
      <p className="mt-2 text-[11px] leading-5 text-slate-500">
        Answers use only this listing&apos;s recorded details (not the seller&apos;s description) and never judge condition or value.
        Always confirm with the seller.
      </p>
    </div>
  );
}

function CostPanel({ vehicleId }: { vehicleId: number }) {
  const [km, setKm] = useState(12000);
  const [years, setYears] = useState(3);
  const [cost, setCost] = useState<Cost | null>(null);
  const [error, setError] = useState<{ message: string; signIn: boolean } | null>(null);
  const [showTable, setShowTable] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const latest = useRef(0);

  useEffect(() => {
    const request_ = ++latest.current;
    const timer = window.setTimeout(() => {
      request<Cost>(`/api/v1/cars/${vehicleId}/ownership-cost?km_per_year=${km}&years=${years}`)
        .then((result) => {
          if (request_ === latest.current) {
            setCost(result);
            setError(null);
          }
        })
        .catch((err) => {
          if (request_ === latest.current)
            setError({ message: err instanceof Error ? err.message : "Couldn't estimate costs.", signIn: err instanceof ApiError && err.status === 401 });
        });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [vehicleId, km, years]);

  if (error?.signIn) return <SignInPrompt />;

  return (
    <div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="block text-xs text-slate-400">
          <span className="flex justify-between">
            <span>Kilometres a year</span>
            <span className="font-semibold text-white tabular">{km.toLocaleString("en-NZ")} km</span>
          </span>
          <input
            type="range"
            min={2000}
            max={40000}
            step={1000}
            value={km}
            onChange={(event) => setKm(Number(event.target.value))}
            className="mt-2 w-full accent-blue-500"
          />
        </label>
        <fieldset className="text-xs text-slate-400">
          <legend>Years of ownership</legend>
          <div role="radiogroup" className="mt-2 inline-flex rounded-xl border border-white/10 p-1">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={years === value}
                onClick={() => setYears(value)}
                className={`min-h-9 min-w-10 rounded-lg text-xs font-semibold ${years === value ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`}
              >
                {value}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      {error && <p role="alert" className="mt-3 text-sm text-red-200">{error.message}</p>}
      {cost && (
        <div className="mt-5">
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Estimated cost over {cost.years} yr</p>
              <p className="mt-1 text-3xl font-semibold text-white tabular">{money(cost.total_nzd)}</p>
            </div>
            <p className="pb-1 text-sm text-slate-300 tabular">
              ≈ {money(cost.per_week_nzd)}/week · {money(cost.per_year_nzd)}/year · ${cost.cost_per_km_nzd.toFixed(2)}/km
            </p>
          </div>
          {/* One stacked bar: the three biggest costs, then "Other"; the list below has every line and value. */}
          <div className="mt-4 flex h-4 gap-[2px] overflow-hidden rounded" role="img" aria-label="Share of total cost by category; the list below has each value.">
            {[
              ...cost.breakdown.slice(0, 3).map((line) => ({ keys: [line.key], label: line.label, total: line.total_nzd })),
              ...(cost.breakdown.length > 3
                ? [{ keys: cost.breakdown.slice(3).map((line) => line.key), label: "Other", total: cost.breakdown.slice(3).reduce((sum, line) => sum + line.total_nzd, 0) }]
                : []),
            ].map((segment, index) => (
              <div
                key={segment.label}
                title={`${segment.label}: ${money(segment.total)}`}
                onPointerEnter={() => setActive(segment.keys[0])}
                onPointerLeave={() => setActive(null)}
                style={{
                  width: `${(segment.total / cost.total_nzd) * 100}%`,
                  background: ORDINAL[index],
                  opacity: active && !segment.keys.includes(active) ? 0.45 : 1,
                }}
              />
            ))}
          </div>
          <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            {cost.breakdown.map((line, index) => (
              <li
                key={line.key}
                className={`flex items-center justify-between gap-3 rounded-md px-1 ${active === line.key || (index >= 3 && active !== null && cost.breakdown.findIndex((l) => l.key === active) >= 3) ? "bg-white/[0.04]" : ""}`}
                onPointerEnter={() => setActive(line.key)}
                onPointerLeave={() => setActive(null)}
              >
                <span className="flex items-center gap-2 text-slate-300">
                  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ background: ORDINAL[Math.min(index, ORDINAL.length - 1)] }} />
                  {line.label}
                </span>
                <span className="text-white tabular">{money(line.total_nzd)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-400 tabular">
            Running costs (excluding depreciation): {money(cost.running_costs_per_year_nzd)} a year. Estimated value after {cost.years} yr:{" "}
            {money(cost.estimated_value_after_nzd)}.
          </p>
          <TableToggle open={showTable} onToggle={() => setShowTable((value) => !value)} />
          {showTable && (
            <DataTable
              caption="Estimated cost of ownership"
              head={["Cost", "Total", "Per year"]}
              rows={cost.breakdown.map((line) => [line.label, money(line.total_nzd), money(line.per_year_nzd)])}
            />
          )}
          <details className="mt-3 text-xs text-slate-400">
            <summary className="cursor-pointer font-semibold text-slate-300">How this is estimated</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 leading-5">
              {cost.assumptions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </details>
          <p className="mt-3 text-[11px] leading-5 text-slate-500">{cost.disclaimer}</p>
        </div>
      )}
    </div>
  );
}

/* REVV AI on a listing: grounded Q&A and a cost-of-ownership estimate. */
export default function ListingAI({ vehicleId, isDemo }: { vehicleId: number; isDemo: boolean }) {
  const [tab, setTab] = useState<"ask" | "cost">("ask");
  return (
    <section className="revv-card relative overflow-hidden rounded-3xl p-6 sm:p-8" aria-labelledby="listing-ai-heading">
      <div aria-hidden="true" className="pointer-events-none absolute -left-20 -top-24 h-56 w-56 rounded-full bg-blue-500/10 blur-3xl" />
      <div className="relative">
        <p className="revv-eyebrow">REVV AI</p>
        <h2 id="listing-ai-heading" className="mt-2 text-2xl font-semibold tracking-tight">
          Ask about this car
        </h2>
        {isDemo && <p className="mt-2 text-xs font-semibold text-amber-300">Demonstration listing: not for sale. Answers are for illustration.</p>}
        <div role="tablist" aria-label="REVV AI tools" className="mt-4 inline-flex rounded-xl border border-white/10 p-1">
          {(
            [
              ["ask", "Questions"],
              ["cost", "Cost to own"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              id={`listing-ai-tab-${value}`}
              aria-selected={tab === value}
              aria-controls={`listing-ai-panel-${value}`}
              onClick={() => setTab(value)}
              className={`min-h-9 rounded-lg px-4 text-xs font-semibold ${tab === value ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`listing-ai-panel-${tab}`} aria-labelledby={`listing-ai-tab-${tab}`}>
          {tab === "ask" ? <AskPanel vehicleId={vehicleId} /> : <CostPanel vehicleId={vehicleId} />}
        </div>
      </div>
    </section>
  );
}
