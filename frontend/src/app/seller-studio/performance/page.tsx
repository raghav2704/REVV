"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import SignInRequired from "@/components/SignInRequired";
import ViewsChart, { type PriceMarker, type ViewPoint } from "@/components/seller/ViewsChart";
import ListingToolsPanel, { type ToolsListing } from "@/components/seller/ListingToolsPanel";
import InventoryReview from "@/components/seller/InventoryReview";
import DashboardAsk from "@/components/seller/DashboardAsk";
import Sparkline from "@/components/charts/Sparkline";
import FunnelChart, { type FunnelStage } from "@/components/charts/FunnelChart";
import DaysOnMarketChart, { type DaysOnMarket } from "@/components/charts/DaysOnMarketChart";
import MarketScatter, { type ScatterComparable } from "@/components/charts/MarketScatter";

type PricePosition =
  | { available: false; comparable_count: number }
  | {
      available: true;
      position: "below" | "within" | "above";
      difference_pct: number;
      low_nzd: number;
      high_nzd: number;
      comparable_count: number;
      uses_demo_listings: boolean;
    };

type ListingMetrics = {
  vehicle_id: number;
  title: string;
  variant: string | null;
  listing_status: string;
  is_demo: boolean;
  price_nzd: number;
  views_7d: number;
  views_prev_7d: number;
  views_30d: number;
  views_total: number;
  watchers: number;
  enquiries: number;
  offers: number;
  offers_awaiting_you: number;
  best_open_offer_nzd: number | null;
  offer_rate_pct: number | null;
  days_listed: number | null;
  days_listed_estimated: boolean;
  price_changes: number;
  original_price_nzd: number | null;
  photos: number;
  missing_specs: string[];
  price_position: PricePosition | null;
  views_daily_14d?: number[];
};

type Insight = {
  kind: string;
  severity: "high" | "medium" | "low";
  vehicle_id: number;
  title: string;
  message: string;
  action: string;
  comparable_count?: number;
};

type Analytics = {
  range_days: number;
  today: string;
  kpis: {
    listings: number;
    active_listings: number;
    views_7d: number;
    views_prev_7d: number;
    views_30d: number;
    views_total: number;
    watchers: number;
    enquiries: number;
    offers: number;
    offers_awaiting_you: number;
    best_open_offer_nzd: number | null;
    offer_rate_pct: number | null;
    avg_days_listed: number | null;
    days_listed_estimated: boolean;
  };
  series: ViewPoint[];
  listings: ListingMetrics[];
  insights: Insight[];
  funnel: Funnel;
  days_on_market: DaysOnMarket;
};

type Funnel = { range_days: number; stages: FunnelStage[]; note: string };

type ListingDetail = {
  range_days: number;
  listing: ListingMetrics;
  series: ViewPoint[];
  funnel: Funnel;
  price_history: PriceMarker[];
};

type Pricing = {
  available: boolean;
  reason?: string;
  low_nzd?: number;
  mid_nzd?: number;
  high_nzd?: number;
  your_price_nzd?: number;
  your_mileage_km?: number;
  your_year?: number;
  comparables?: ScatterComparable[];
};

type Focus = { id: number; detail: ListingDetail | null; pricing: Pricing | null; error: string };

type SortKey = "title" | "views_7d" | "views_30d" | "watchers" | "enquiries" | "offers" | "best_open_offer_nzd" | "days_listed" | "price_nzd";

const RANGES = [7, 30, 90] as const;

const COLUMNS: { key: SortKey; label: string; short?: string; numeric: boolean }[] = [
  { key: "title", label: "Listing", numeric: false },
  { key: "views_7d", label: "Views 7d", numeric: true },
  { key: "views_30d", label: "Views 30d", numeric: true },
  { key: "watchers", label: "Watchers", numeric: true },
  { key: "enquiries", label: "Enquiries", numeric: true },
  { key: "offers", label: "Offers", numeric: true },
  { key: "best_open_offer_nzd", label: "Best open offer", numeric: true },
  { key: "days_listed", label: "Days listed", numeric: true },
  { key: "price_nzd", label: "Price", numeric: true },
];

const money = (value: number) =>
  new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", maximumFractionDigits: 0 }).format(value);
const count = (value: number) => value.toLocaleString("en-NZ");

class SignedOut extends Error {}

/* Listings live before migration 010 have a backfilled date: show "≥N", and
   nothing at all until a full day has passed since tracking began. */
function daysLabel(days: number | null, estimated: boolean) {
  if (days === null) return null;
  if (!estimated) return `${days}`;
  return days === 0 ? null : `≥${days}`;
}

function Kpi({ label, value, detail, accent = false }: { label: string; value: string; detail?: React.ReactNode; accent?: boolean }) {
  return (
    <div className={`revv-card rounded-2xl p-4 sm:p-5 ${accent ? "border-blue-400/40 bg-blue-500/[0.08]" : ""}`}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="mt-3 text-2xl font-semibold text-white tabular sm:text-[28px]">{value}</p>
      {detail && <div className="mt-1.5 text-xs leading-5 text-slate-400">{detail}</div>}
    </div>
  );
}

function Delta({ now, before }: { now: number; before: number }) {
  if (now === 0 && before === 0) return <span>No views in the last 14 days</span>;
  if (before === 0) return <span>vs none the week before</span>;
  const change = Math.round(((now - before) / before) * 100);
  const up = change >= 0;
  return (
    <span>
      <span className={up ? "text-emerald-300" : "text-amber-300"}>
        {up ? "▲" : "▼"} {Math.abs(change)}%
      </span>{" "}
      vs previous 7 days
    </span>
  );
}

function PositionBadge({ position }: { position: PricePosition | null }) {
  if (!position) return null;
  if (!position.available) {
    return <span className="text-[11px] text-slate-500">Too few comparables</span>;
  }
  const style =
    position.position === "above"
      ? "border-amber-400/30 text-amber-200"
      : position.position === "below"
        ? "border-cyan-400/30 text-cyan-200"
        : "border-emerald-400/30 text-emerald-200";
  const label = position.position === "within" ? "In range" : `${Math.abs(position.difference_pct).toFixed(0)}% ${position.position}`;
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${style}`}
      title={`Estimate from ${position.comparable_count} comparable REVV listings`}
    >
      Est. {label}
    </span>
  );
}

const SEVERITY = {
  high: { dot: "bg-rose-400", label: "Act now" },
  medium: { dot: "bg-amber-400", label: "Worth doing" },
  low: { dot: "bg-slate-400", label: "Nice to have" },
} as const;

function insightHref(insight: Insight) {
  if (insight.kind === "offer_waiting") return "/offers";
  if (insight.kind === "price_position") return null;
  return `/my-listings/${insight.vehicle_id}/edit`;
}

export default function PerformancePage() {
  const [data, setData] = useState<Analytics | null>(null);
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "error">("loading");
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [sort, setSort] = useState<{ key: SortKey; direction: "asc" | "desc" }>({ key: "views_7d", direction: "desc" });
  const [tools, setTools] = useState<{ listing: ToolsListing; tab: "pricing" | "description" } | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const focusRequest = useRef(0);
  const chartsRef = useRef<HTMLDivElement>(null);
  // The latest request wins: switching range mid-load must never leave an
  // older range's figures on screen.
  const latest = useRef(0);

  const load = useCallback(async (range: number) => {
    const request = ++latest.current;
    setRefreshing(true);
    try {
      const response = await fetch(`/api/v1/seller/analytics?days=${range}`, { credentials: "include", cache: "no-store" });
      if (response.status === 401) throw new SignedOut();
      const body = await response.json().catch(() => null);
      if (!response.ok || !body || !Array.isArray(body.listings)) {
        throw new Error(typeof body?.detail === "string" ? body.detail : "Couldn't load your listing performance.");
      }
      if (request !== latest.current) return;
      setData(body as Analytics);
      setState("ready");
      setError("");
    } catch (err) {
      if (request !== latest.current) return;
      if (err instanceof SignedOut) {
        setState("signed-out");
      } else {
        setError(err instanceof Error ? err.message : "Couldn't load your listing performance.");
        setState((current) => (current === "ready" ? "ready" : "error"));
      }
    } finally {
      if (request === latest.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetches analytics for the selected range; state updates happen after the request resolves
    void load(days);
  }, [days, load]);

  /* Per-listing drill-down: its own views (with price changes), funnel and
     market scatter. The latest selection wins. */
  const loadFocus = useCallback(async (id: number, range: number) => {
    const request = ++focusRequest.current;
    setFocus((current) => (current?.id === id ? current : { id, detail: null, pricing: null, error: "" }));
    const get = async <T,>(path: string) => {
      const response = await fetch(path, { credentials: "include", cache: "no-store" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.detail === "string" ? body.detail : "Couldn't load this listing.");
      return body as T;
    };
    try {
      const [detail, pricing] = await Promise.all([
        get<ListingDetail>(`/api/v1/seller/listings/${id}/analytics?days=${range}`),
        get<Pricing>(`/api/v1/seller/listings/${id}/pricing`).catch(() => null),
      ]);
      if (request === focusRequest.current) setFocus({ id, detail, pricing, error: "" });
    } catch (err) {
      if (request === focusRequest.current)
        setFocus({ id, detail: null, pricing: null, error: err instanceof Error ? err.message : "Couldn't load this listing." });
    }
  }, []);

  useEffect(() => {
    if (focus === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- refetches the focused listing when the range changes; state updates after the request resolves
    void loadFocus(focus.id, days);
    // Only the range and the selected id should trigger a refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, focus?.id, loadFocus]);

  function focusOn(id: number | null, scroll = false) {
    if (id === null) {
      focusRequest.current++;
      setFocus(null);
    } else {
      setFocus({ id, detail: null, pricing: null, error: "" });
    }
    // Wait for the re-render so the smooth scroll isn't cancelled by layout changes.
    if (scroll) window.setTimeout(() => chartsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }

  const sorted = useMemo(() => {
    const rows = [...(data?.listings ?? [])];
    const { key, direction } = sort;
    rows.sort((a, b) => {
      const left = a[key];
      const right = b[key];
      if (left === right) return b.vehicle_id - a.vehicle_id;
      if (left === null) return 1;
      if (right === null) return -1;
      const result = typeof left === "string" ? left.localeCompare(right as string) : (left as number) - (right as number);
      return direction === "asc" ? result : -result;
    });
    return rows;
  }, [data, sort]);

  function toggleSort(key: SortKey) {
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
        : { key, direction: key === "title" ? "asc" : "desc" }
    );
  }

  function openTools(row: ListingMetrics, tab: "pricing" | "description") {
    setTools({ listing: { vehicle_id: row.vehicle_id, title: row.title, price_nzd: row.price_nzd, is_demo: row.is_demo }, tab });
  }

  const kpis = data?.kpis;
  const focusDetail = focus?.detail ?? null;
  const chartSeries = focus ? (focusDetail?.series ?? null) : (data?.series ?? null);
  const windowViews = chartSeries?.reduce((sum, point) => sum + point.views, 0) ?? 0;
  const focusTitle = focus ? (data?.listings.find((item) => item.vehicle_id === focus.id)?.title ?? "Listing") : null;
  const funnel = focus ? focusDetail?.funnel : data?.funnel;

  return (
    <main className="min-h-screen px-4 pb-20 pt-8 text-white sm:px-6 sm:pt-10">
      <div className="mx-auto max-w-7xl">
        <Link href="/seller-studio" className="text-sm font-semibold text-blue-300 hover:text-white">
          ← Seller Studio
        </Link>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="revv-eyebrow">REVV / Seller Studio</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Listing performance</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">
              How buyers respond to your listings, what to fix next, and where your prices sit. Counts never show who
              viewed or watched.
            </p>
          </div>
          {state !== "signed-out" && (
            <div className="flex items-center gap-2">
              <div role="radiogroup" aria-label="Date range" className="revv-glass inline-flex rounded-xl p-1">
                {RANGES.map((range) => (
                  <button
                    key={range}
                    type="button"
                    role="radio"
                    aria-checked={days === range}
                    onClick={() => setDays(range)}
                    className={`min-h-9 rounded-lg px-3 text-xs font-semibold tabular ${days === range ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`}
                  >
                    {range} days
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void load(days)}
                disabled={refreshing}
                className="revv-glass min-h-11 rounded-xl px-4 text-xs font-semibold text-slate-200 hover:text-white disabled:opacity-60"
              >
                {refreshing ? "Refreshing…" : "Refresh"}
              </button>
            </div>
          )}
        </div>

        {state === "signed-out" && (
          <div className="mt-10">
            <SignInRequired what="your listing performance" detail="Views, watchers, enquiries, offers and price guidance for the cars you sell on REVV." />
          </div>
        )}

        {state === "error" && (
          <div role="alert" className="mt-10 rounded-2xl border border-red-400/30 bg-red-500/10 p-6 text-sm text-red-100">
            <p>{error}</p>
            <button type="button" onClick={() => void load(days)} className="mt-3 font-semibold underline">
              Try again
            </button>
          </div>
        )}

        {state === "loading" && (
          <div className="mt-8 space-y-5" aria-busy="true" aria-label="Loading listing performance">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="revv-card h-[112px] animate-pulse rounded-2xl" />
              ))}
            </div>
            <div className="revv-card h-[300px] animate-pulse rounded-3xl" />
            <div className="revv-card h-[260px] animate-pulse rounded-3xl" />
          </div>
        )}

        {state === "ready" && data && kpis && (
          <>
            {error && <p role="status" className="mt-6 text-sm text-amber-200">{error} Showing the last loaded figures.</p>}

            {kpis.listings === 0 ? (
              <div className="revv-card mx-auto mt-10 max-w-xl rounded-3xl p-8 text-center sm:p-10">
                <h2 className="text-xl font-semibold">No listings yet</h2>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-400">
                  Once you list a car, its views, watchers, enquiries and offers appear here.
                </p>
                <Link href="/sell" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-blue-600 px-5 text-sm font-semibold hover:bg-blue-500">
                  List a car
                </Link>
              </div>
            ) : (
              <>
                <section aria-label="Key figures" className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                  <Kpi label="Views · 7 days" value={count(kpis.views_7d)} detail={<Delta now={kpis.views_7d} before={kpis.views_prev_7d} />} />
                  <Kpi label="Watchers" value={count(kpis.watchers)} detail="On buyers’ watchlists" />
                  <Kpi label="Enquiries" value={count(kpis.enquiries)} detail="Buyer conversations" />
                  <Kpi
                    label="Offers"
                    value={count(kpis.offers)}
                    accent={kpis.offers_awaiting_you > 0}
                    detail={kpis.offers_awaiting_you > 0 ? <Link href="/offers" className="text-blue-300 hover:text-white">{kpis.offers_awaiting_you} awaiting you →</Link> : "None awaiting you"}
                  />
                  <Kpi
                    label="Offer rate"
                    value={kpis.offer_rate_pct === null ? "—" : `${kpis.offer_rate_pct}%`}
                    detail={kpis.best_open_offer_nzd ? `Best open offer ${money(kpis.best_open_offer_nzd)}` : "Offers per 100 views"}
                  />
                  <Kpi
                    label="Avg days listed"
                    value={kpis.avg_days_listed === null ? "—" : (daysLabel(kpis.avg_days_listed, kpis.days_listed_estimated) ?? "—")}
                    detail={`${kpis.active_listings} active of ${kpis.listings}`}
                  />
                </section>

                <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                  <InventoryReview
                    onFocusListing={(id) => focusOn(id, true)}
                    onOpenPricing={(id) => {
                      const row = data.listings.find((item) => item.vehicle_id === id);
                      if (row) openTools(row, "pricing");
                    }}
                  />
                  <DashboardAsk onFocusListing={(id) => focusOn(id, true)} />
                </div>

                <div ref={chartsRef} className="mt-5 grid scroll-mt-24 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
                  <section className="revv-card min-w-0 rounded-3xl p-5 sm:p-6" aria-labelledby="views-heading">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 id="views-heading" className="text-base font-semibold">
                          Views over time{focusTitle ? `: ${focusTitle}` : ""}
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-400 tabular">
                          {count(windowViews)} views · last {data.range_days} days
                        </p>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-slate-400">
                        <span>Show</span>
                        <select
                          value={focus?.id ?? ""}
                          onChange={(event) => focusOn(event.target.value ? Number(event.target.value) : null)}
                          className="min-h-9 max-w-[220px] rounded-lg border border-white/10 bg-[#0a1220] px-2 text-xs text-white"
                        >
                          <option value="">All listings</option>
                          {data.listings.map((row) => (
                            <option key={row.vehicle_id} value={row.vehicle_id}>
                              {row.title}
                              {row.is_demo ? " (demo)" : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      One view per person, per listing, per day. Your own visits and bots aren’t counted.
                      {focus ? " Diamonds mark your price changes." : ""}
                    </p>
                    <div className="mt-4">
                      {focus && focus.error ? (
                        <p role="alert" className="text-sm text-red-200">{focus.error}</p>
                      ) : chartSeries ? (
                        <div className={refreshing ? "opacity-60 transition-opacity" : "transition-opacity"}>
                          <ViewsChart
                            key={focus?.id ?? "all"}
                            series={chartSeries}
                            markers={focusDetail?.price_history ?? []}
                            label={focusTitle ? `Views per day for ${focusTitle}` : "Views per day across your listings"}
                          />
                        </div>
                      ) : (
                        <div className="h-[220px] animate-pulse rounded-xl bg-white/[0.03]" aria-busy="true" />
                      )}
                    </div>
                  </section>

                  <section className="revv-card rounded-3xl p-5 sm:p-6" aria-labelledby="insights-heading">
                    <div className="flex items-baseline justify-between">
                      <h2 id="insights-heading" className="text-base font-semibold">What to do next</h2>
                      <span className="text-xs text-slate-400 tabular">{data.insights.length}</span>
                    </div>
                    {data.insights.length === 0 ? (
                      <p className="mt-6 text-sm leading-6 text-slate-400">Nothing needs attention right now. Your active listings are complete.</p>
                    ) : (
                      <ul className="mt-4 space-y-2 lg:max-h-[340px] lg:overflow-y-auto lg:pr-1">
                        {data.insights.map((insight, index) => {
                          const href = insightHref(insight);
                          const row = data.listings.find((item) => item.vehicle_id === insight.vehicle_id);
                          return (
                            <li key={`${insight.kind}-${insight.vehicle_id}-${index}`} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${SEVERITY[insight.severity].dot}`} />
                                <span>{SEVERITY[insight.severity].label}</span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate">{insight.title}</span>
                              </div>
                              <p className="mt-1.5 text-sm leading-5 text-slate-200">{insight.message}</p>
                              {href ? (
                                <Link href={href} className="mt-2 inline-block text-xs font-semibold text-blue-300 hover:text-white">
                                  {insight.action} →
                                </Link>
                              ) : (
                                row && (
                                  <button type="button" onClick={() => openTools(row, "pricing")} className="mt-2 text-xs font-semibold text-blue-300 hover:text-white">
                                    {insight.action} →
                                  </button>
                                )
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                </div>

                <div className="mt-5 grid gap-5 lg:grid-cols-2">
                  <section className="revv-card min-w-0 rounded-3xl p-5 sm:p-6" aria-labelledby="funnel-heading">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h2 id="funnel-heading" className="text-base font-semibold">
                        Buyer funnel{focusTitle ? `: ${focusTitle}` : ""}
                      </h2>
                      <span className="text-xs text-slate-400">last {data.range_days} days</span>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      Views → watchlist adds → enquiries → offers. Each stage is counted separately, never by following a person.
                    </p>
                    <div className="mt-4">
                      {funnel ? (
                        <FunnelChart stages={funnel.stages} caption={`Buyer funnel, last ${data.range_days} days`} />
                      ) : (
                        <div className="h-40 animate-pulse rounded-xl bg-white/[0.03]" aria-busy="true" />
                      )}
                    </div>
                  </section>

                  {focus ? (
                    <section className="revv-card min-w-0 rounded-3xl p-5 sm:p-6" aria-labelledby="market-heading">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h2 id="market-heading" className="text-base font-semibold">Price vs the market</h2>
                        <button type="button" onClick={() => focusOn(null)} className="min-h-9 text-xs font-semibold text-blue-300 hover:text-white">
                          Back to all listings
                        </button>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-slate-500">Estimate from comparable active REVV listings. Not a valuation.</p>
                      <div className="mt-4">
                        {!focus.detail && !focus.error ? (
                          <div className="h-60 animate-pulse rounded-xl bg-white/[0.03]" aria-busy="true" />
                        ) : focus.pricing?.available && focus.pricing.comparables && focus.pricing.your_mileage_km !== undefined ? (
                          <MarketScatter
                            comparables={focus.pricing.comparables}
                            yourPrice={focus.pricing.your_price_nzd!}
                            yourKm={focus.pricing.your_mileage_km}
                            yourYear={focus.pricing.your_year!}
                            low={focus.pricing.low_nzd!}
                            high={focus.pricing.high_nzd!}
                            mid={focus.pricing.mid_nzd!}
                          />
                        ) : (
                          <p className="text-sm leading-6 text-slate-400">
                            {focus.pricing?.reason ?? "No price estimate for this listing yet."} The scatter appears once at least 3
                            comparable listings are active on REVV.
                          </p>
                        )}
                      </div>
                    </section>
                  ) : (
                    <section className="revv-card min-w-0 rounded-3xl p-5 sm:p-6" aria-labelledby="dom-heading">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h2 id="dom-heading" className="text-base font-semibold">Days on market</h2>
                        <span className="text-xs text-slate-400">active listings</span>
                      </div>
                      <p className="mt-1 text-xs leading-5 text-slate-500">{data.days_on_market.note}</p>
                      <div className="mt-4">
                        <DaysOnMarketChart data={data.days_on_market} />
                      </div>
                    </section>
                  )}
                </div>

                <section className="revv-card mt-5 rounded-3xl" aria-labelledby="table-heading">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 sm:px-6">
                    <h2 id="table-heading" className="text-base font-semibold">Listing performance</h2>
                    <label className="flex items-center gap-2 text-xs text-slate-400 md:hidden">
                      Sort by
                      <select
                        value={`${sort.key}:${sort.direction}`}
                        onChange={(event) => {
                          const [key, direction] = event.target.value.split(":") as [SortKey, "asc" | "desc"];
                          setSort({ key, direction });
                        }}
                        className="min-h-9 rounded-lg border border-white/10 bg-[#0a1220] px-2 text-xs text-white"
                      >
                        {COLUMNS.map((column) => (
                          <option key={column.key} value={`${column.key}:${column.numeric ? "desc" : "asc"}`}>
                            {column.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {/* Cards below md */}
                  <ul className="mt-4 divide-y divide-white/5 md:hidden">
                    {sorted.map((row) => (
                      <li key={row.vehicle_id} className="px-5 py-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <Link href={`/cars/${row.vehicle_id}`} className="block truncate font-semibold text-white hover:text-blue-300">
                              {row.title}
                            </Link>
                            <p className="mt-0.5 text-xs text-slate-400">
                              {money(row.price_nzd)} · {row.listing_status}
                              {row.is_demo && <span className="ml-1.5 font-bold text-amber-300">DEMO</span>}
                            </p>
                          </div>
                          <PositionBadge position={row.price_position} />
                        </div>
                        {row.views_daily_14d && (
                          <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500">
                            <Sparkline values={row.views_daily_14d} width={120} />
                            <span>views, last 14 days</span>
                          </div>
                        )}
                        <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
                          {([["Views 7d", row.views_7d], ["Watch", row.watchers], ["Enquiries", row.enquiries], ["Offers", row.offers]] as const).map(([label, value]) => (
                            <div key={label} className="rounded-lg bg-white/[0.03] py-2">
                              <dt className="text-[10px] uppercase tracking-wide text-slate-500">{label}</dt>
                              <dd className="mt-0.5 text-sm font-semibold tabular">{value}</dd>
                            </div>
                          ))}
                        </dl>
                        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-slate-400">
                          <span>
                            {row.days_listed === null
                              ? row.listing_status === "active" ? "Listing date not recorded" : "Not live"
                              : daysLabel(row.days_listed, row.days_listed_estimated)
                                ? `${daysLabel(row.days_listed, row.days_listed_estimated)} days listed`
                                : "Listing date not recorded"}
                            {row.best_open_offer_nzd ? ` · best offer ${money(row.best_open_offer_nzd)}` : ""}
                          </span>
                          <span className="flex shrink-0 gap-1.5">
                            <button type="button" onClick={() => focusOn(row.vehicle_id, true)} className="min-h-9 rounded-lg border border-white/10 px-3 font-semibold text-slate-200 hover:text-white">
                              Charts
                            </button>
                            <button type="button" onClick={() => openTools(row, "pricing")} className="min-h-9 rounded-lg border border-white/10 px-3 font-semibold text-slate-200 hover:text-white">
                              Tools
                            </button>
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>

                  {/* Table from md */}
                  <div className="mt-4 hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[1080px] text-left text-sm">
                      <thead>
                        <tr className="border-y border-white/[0.06] text-[11px] uppercase tracking-wider text-slate-400">
                          {COLUMNS.map((column) => [
                            column.key === "views_7d" && (
                              <th key="trend" scope="col" className="px-3 py-2.5 text-right font-semibold">
                                Trend 14d
                              </th>
                            ),
                            <th
                              key={column.key}
                              scope="col"
                              aria-sort={sort.key === column.key ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
                              className={`px-3 py-2.5 font-semibold first:pl-6 ${column.numeric ? "text-right" : ""}`}
                            >
                              <button type="button" onClick={() => toggleSort(column.key)} className="inline-flex items-center gap-1 uppercase hover:text-white">
                                {column.label}
                                <span aria-hidden="true" className={sort.key === column.key ? "text-blue-300" : "opacity-0"}>
                                  {sort.direction === "asc" ? "↑" : "↓"}
                                </span>
                              </button>
                            </th>,
                          ])}
                          <th scope="col" className="px-3 py-2.5 pr-6 text-right font-semibold">
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {sorted.map((row) => (
                          <tr key={row.vehicle_id} className="border-b border-white/[0.04] hover:bg-white/[0.02]">
                            <td className="max-w-[260px] py-3 pl-6 pr-3">
                              <Link href={`/cars/${row.vehicle_id}`} className="block truncate font-semibold text-white hover:text-blue-300">
                                {row.title}
                              </Link>
                              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                                <span className="capitalize">{row.listing_status}</span>
                                {row.is_demo && <span className="font-bold text-amber-300">DEMO</span>}
                                {row.photos === 0 && <span className="text-rose-300">No photos</span>}
                              </div>
                            </td>
                            <td className="px-3 text-right">
                              {row.views_daily_14d && <Sparkline values={row.views_daily_14d} />}
                            </td>
                            <td className="px-3 text-right tabular">{row.views_7d}</td>
                            <td className="px-3 text-right tabular">{row.views_30d}</td>
                            <td className="px-3 text-right tabular">{row.watchers}</td>
                            <td className="px-3 text-right tabular">{row.enquiries}</td>
                            <td className="px-3 text-right tabular">
                              {row.offers}
                              {row.offers_awaiting_you > 0 && <span className="ml-1 text-xs text-blue-300">({row.offers_awaiting_you} new)</span>}
                            </td>
                            <td className="px-3 text-right tabular">{row.best_open_offer_nzd ? money(row.best_open_offer_nzd) : "—"}</td>
                            <td className="px-3 text-right tabular" title={row.days_listed_estimated ? "Listed before REVV recorded listing dates" : undefined}>
                              {daysLabel(row.days_listed, row.days_listed_estimated) ?? "—"}
                            </td>
                            <td className="px-3 text-right">
                              <div className="tabular">{money(row.price_nzd)}</div>
                              <div className="mt-0.5">
                                <PositionBadge position={row.price_position} />
                              </div>
                              {row.price_changes > 0 && (
                                <div className="text-[11px] text-slate-500">
                                  {row.price_changes} change{row.price_changes === 1 ? "" : "s"}
                                  {row.original_price_nzd ? ` · was ${money(row.original_price_nzd)}` : ""}
                                </div>
                              )}
                            </td>
                            <td className="py-3 pl-3 pr-6 text-right">
                              <div className="flex justify-end gap-1.5">
                                <button type="button" onClick={() => focusOn(row.vehicle_id, true)} className="min-h-9 rounded-lg border border-white/10 px-2.5 text-xs font-semibold text-slate-200 hover:border-blue-400/40 hover:text-white">
                                  Charts
                                </button>
                                <button type="button" onClick={() => openTools(row, "pricing")} className="min-h-9 rounded-lg border border-white/10 px-2.5 text-xs font-semibold text-slate-200 hover:border-blue-400/40 hover:text-white">
                                  Price
                                </button>
                                <button type="button" onClick={() => openTools(row, "description")} className="min-h-9 rounded-lg border border-white/10 px-2.5 text-xs font-semibold text-slate-200 hover:border-blue-400/40 hover:text-white">
                                  Describe
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="px-5 pb-5 pt-4 text-xs leading-5 text-slate-500 sm:px-6">
                    Price positions are estimates from comparable active REVV asking prices, shown only when at least 3
                    comparables exist. “≥” marks listings that went live before REVV recorded listing dates (2 Dec 2026); they show “—” for their first day.
                  </p>
                </section>
              </>
            )}
          </>
        )}
      </div>

      {tools && (
        <ListingToolsPanel
          key={`${tools.listing.vehicle_id}-${tools.tab}`}
          listing={tools.listing}
          initialTab={tools.tab}
          onClose={() => setTools(null)}
          onSaved={() => void load(days)}
        />
      )}
    </main>
  );
}
