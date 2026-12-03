"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiError, money, postJson } from "@/lib/api";
import { DataTable, LegendItem, SERIES, TableToggle } from "@/components/charts/chartKit";

type Car = {
  vehicle_id: number;
  title: string;
  is_demo: boolean;
  price_nzd: number;
  cost_per_year_nzd: number;
  running_costs_per_year_nzd: number;
  depreciation_per_year_nzd: number;
  total_cost_nzd: number;
  cost_per_km_nzd: number;
  strengths: string[];
  watch_outs: string[];
};
type Leader = { measure: string; label: string; vehicle_ids: number[]; titles: string[]; value: string };
type Result = {
  cars: Car[];
  leaders: Leader[];
  summary: string;
  provider: "claude" | "rules";
  notice: string | null;
  years: number;
  km_per_year: number;
  assumptions: string[];
  disclaimer: string;
};

const SEGMENTS = [
  { key: "running_costs_per_year_nzd", label: "Running costs", color: SERIES.market },
  { key: "depreciation_per_year_nzd", label: "Depreciation", color: SERIES.third },
] as const;

/* REVV AI take on a shortlist: estimated yearly cost to own (running costs vs
   depreciation, stacked on one shared scale), who leads on what, and a
   grounded summary. Hover or focus a segment for its value; table view too. */
export default function CompareInsight({ vehicleIds }: { vehicleIds: number[] }) {
  const [km, setKm] = useState(12000);
  const [years, setYears] = useState(3);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<{ message: string; signIn: boolean } | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);
  const latest = useRef(0);
  const key = vehicleIds.join(",");

  useEffect(() => {
    const request = ++latest.current;
    const timer = window.setTimeout(() => {
      postJson<Result>("/api/v1/cars/compare-insight", { vehicle_ids: key.split(",").map(Number), km_per_year: km, years })
        .then((body) => {
          if (request === latest.current) {
            setResult(body);
            setError(null);
          }
        })
        .catch((err) => {
          if (request === latest.current)
            setError({ message: err instanceof Error ? err.message : "Couldn't compare these cars.", signIn: err instanceof ApiError && err.status === 401 });
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [key, km, years]);

  if (error?.signIn) {
    return (
      <p className="mb-6 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-300">
        <Link href="/login" className="font-semibold text-blue-300 hover:text-white">
          Sign in
        </Link>{" "}
        to see REVV AI&apos;s cost-to-own comparison and trade-offs.
      </p>
    );
  }

  const max = Math.max(1, ...(result?.cars ?? []).map((car) => car.cost_per_year_nzd));

  return (
    <section className="mb-6 rounded-2xl border border-blue-400/20 bg-blue-500/[0.05] p-4 sm:p-5" aria-labelledby="compare-ai-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[.2em] text-blue-300">REVV AI</p>
          <h3 id="compare-ai-heading" className="mt-1 text-lg font-semibold">
            Estimated cost to own, and the trade-offs
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <label className="flex items-center gap-2">
            <span className="tabular">{km.toLocaleString("en-NZ")} km/yr</span>
            <input
              type="range"
              min={2000}
              max={40000}
              step={1000}
              value={km}
              onChange={(event) => setKm(Number(event.target.value))}
              aria-label="Kilometres a year"
              className="w-28 accent-blue-500"
            />
          </label>
          <div role="radiogroup" aria-label="Years of ownership" className="inline-flex rounded-lg border border-white/10 p-0.5">
            {[1, 2, 3, 5].map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={years === value}
                onClick={() => setYears(value)}
                className={`min-h-8 min-w-9 rounded-md px-2 font-semibold ${years === value ? "bg-white/10 text-white" : "hover:text-white"}`}
              >
                {value}y
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <p role="alert" className="mt-3 text-sm text-red-200">{error.message}</p>}
      {!result && !error && <div className="mt-4 h-32 animate-pulse rounded-xl bg-white/[0.03]" aria-busy="true" />}

      {result && (
        <div aria-live="polite">
          <p className="mt-3 text-sm leading-6 text-slate-100">{result.summary}</p>
          {result.notice && <p className="mt-1 text-xs text-amber-200">{result.notice}</p>}
          <p className="mt-1 text-[11px] text-slate-500">
            {result.provider === "claude" ? "Summary by Claude from the figures below" : "Summary from REVV rules"}
          </p>

          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1">
            {SEGMENTS.map((segment) => (
              <LegendItem key={segment.key} color={segment.color} label={`${segment.label} / yr`} />
            ))}
          </div>
          <ul className="mt-2 space-y-3" aria-label={`Estimated cost to own per year over ${result.years} years`}>
            {result.cars.map((car) => (
              <li key={car.vehicle_id}>
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="truncate font-semibold text-slate-200">
                    {car.title}
                    {car.is_demo && <span className="ml-1.5 text-[10px] font-bold text-amber-300">DEMO</span>}
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-white tabular">{money(car.cost_per_year_nzd)}/yr</span>
                </div>
                <div className="mt-1 flex h-4 gap-[2px]" style={{ width: `${(car.cost_per_year_nzd / max) * 100}%` }}>
                  {SEGMENTS.map((segment) => {
                    const value = car[segment.key];
                    const id = `${car.vehicle_id}-${segment.key}`;
                    return (
                      <button
                        key={segment.key}
                        type="button"
                        aria-label={`${car.title}, ${segment.label}: ${money(value)} a year`}
                        onPointerEnter={() => setActive(id)}
                        onPointerLeave={() => setActive(null)}
                        onFocus={() => setActive(id)}
                        onBlur={() => setActive(null)}
                        className="h-4 rounded-sm outline-none first:rounded-l last:rounded-r focus-visible:ring-2 focus-visible:ring-white/70"
                        style={{
                          width: `${(value / car.cost_per_year_nzd) * 100}%`,
                          background: segment.color,
                          opacity: active && active !== id ? 0.55 : 1,
                        }}
                      />
                    );
                  })}
                </div>
                <p className={`mt-1 text-[11px] text-slate-400 tabular ${active?.startsWith(`${car.vehicle_id}-`) ? "" : "invisible"}`} aria-hidden="true">
                  {active?.startsWith(`${car.vehicle_id}-`) &&
                    SEGMENTS.filter((s) => active.endsWith(s.key)).map((s) => `${s.label}: ${money(car[s.key])}/yr`)}
                </p>
              </li>
            ))}
          </ul>
          <TableToggle open={showTable} onToggle={() => setShowTable((value) => !value)} />
          {showTable && (
            <DataTable
              caption="Estimated cost to own"
              head={["Car", "Per year", "Running / yr", "Depreciation / yr", `Total ${result.years} yr`, "Per km"]}
              rows={result.cars.map((car) => [
                car.title,
                money(car.cost_per_year_nzd),
                money(car.running_costs_per_year_nzd),
                money(car.depreciation_per_year_nzd),
                money(car.total_cost_nzd),
                `$${car.cost_per_km_nzd.toFixed(2)}`,
              ])}
            />
          )}

          {result.leaders.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="Who leads on each measure">
              {result.leaders.map((leader) => (
                <li key={leader.measure} className="rounded-full border border-white/10 px-3 py-1 text-[11px] text-slate-300">
                  <span className="text-slate-500">{leader.label}:</span> {leader.titles.join(", ")} ({leader.value})
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {result.cars.map((car) => (
              <div key={car.vehicle_id} className="rounded-xl border border-white/[0.07] p-3 text-xs">
                <p className="font-semibold text-white">{car.title}</p>
                {car.strengths.length > 0 && (
                  <ul className="mt-2 space-y-1 text-emerald-200">
                    {car.strengths.map((item) => (
                      <li key={item}>
                        <span aria-hidden="true">+ </span>
                        {item}
                      </li>
                    ))}
                  </ul>
                )}
                {car.watch_outs.length > 0 && (
                  <ul className="mt-2 space-y-1 text-amber-200">
                    {car.watch_outs.map((item) => (
                      <li key={item}>
                        <span aria-hidden="true">! </span>
                        {item}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
          <details className="mt-3 text-[11px] text-slate-400">
            <summary className="cursor-pointer font-semibold text-slate-300">How costs are estimated</summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 leading-5">
              {result.assumptions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </details>
          <p className="mt-2 text-[11px] leading-5 text-slate-500">{result.disclaimer}</p>
        </div>
      )}
    </section>
  );
}
