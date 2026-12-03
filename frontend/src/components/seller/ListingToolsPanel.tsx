"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import MarketScatter, { type ScatterComparable } from "@/components/charts/MarketScatter";

type Comparable = ScatterComparable;

type Pricing = {
  available: boolean;
  estimate: true;
  comparable_count: number;
  minimum_comparables: number;
  uses_demo_listings: boolean;
  disclaimer: string;
  reason?: string;
  basis?: string;
  low_nzd?: number;
  mid_nzd?: number;
  high_nzd?: number;
  your_price_nzd?: number;
  your_mileage_km?: number;
  your_year?: number;
  position?: "below" | "within" | "above";
  difference_pct?: number;
  reasons?: string[];
  comparables?: Comparable[];
};

type Draft = {
  draft: string;
  provider: "claude" | "rules";
  notice: string | null;
  missing_fields: string[];
  warnings: string[];
  guidance: string;
};

export type ToolsListing = { vehicle_id: number; title: string; price_nzd: number; is_demo: boolean };

const money = (value: number) =>
  new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", maximumFractionDigits: 0 }).format(value);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: "include", cache: "no-store", ...init });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      response.status === 429
        ? "Too many requests. Wait a minute and try again."
        : typeof data?.detail === "string"
          ? data.detail
          : `Request failed (${response.status})`
    );
  }
  return data as T;
}

function PriceRange({ pricing }: { pricing: Pricing }) {
  const low = pricing.low_nzd!;
  const high = pricing.high_nzd!;
  const price = pricing.your_price_nzd!;
  const min = Math.min(low, price) * 0.92;
  const max = Math.max(high, price) * 1.08;
  const at = (value: number) => `${((value - min) / (max - min)) * 100}%`;
  return (
    <div className="mt-5">
      <div className="relative h-2 rounded-full bg-white/[0.06]" aria-hidden="true">
        <div className="absolute inset-y-0 rounded-full bg-blue-500/40" style={{ left: at(low), right: `calc(100% - ${at(high)})` }} />
        <div
          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#0d1626] bg-white"
          style={{ left: at(price) }}
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-4 rounded-full bg-blue-500/60" />
          Estimated range {money(low)}–{money(high)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-white" />
          Your price {money(price)}
        </span>
      </div>
    </div>
  );
}

function PricingTab({ listing }: { listing: ToolsListing }) {
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    request<Pricing>(`/api/v1/seller/listings/${listing.vehicle_id}/pricing`)
      .then((data) => active && setPricing(data))
      .catch((err: Error) => active && setError(err.message));
    return () => {
      active = false;
    };
  }, [listing.vehicle_id]);

  if (error) return <p className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-200">{error}</p>;
  if (!pricing)
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="h-6 w-1/2 animate-pulse rounded bg-white/[0.06]" />
        <div className="h-2 animate-pulse rounded bg-white/[0.06]" />
        <div className="h-16 animate-pulse rounded bg-white/[0.06]" />
      </div>
    );

  if (!pricing.available) {
    return (
      <div>
        <p className="text-sm font-semibold text-white">Not enough comparable listings yet</p>
        <p className="mt-2 text-sm leading-6 text-slate-400">{pricing.reason}</p>
        <p className="mt-4 text-xs leading-5 text-slate-500">
          Guidance appears once at least {pricing.minimum_comparables} similar active listings are on REVV, so a thin
          sample never passes for a market price.
        </p>
      </div>
    );
  }

  const tone =
    pricing.position === "above" ? "text-amber-300" : pricing.position === "below" ? "text-cyan-300" : "text-emerald-300";
  return (
    <div>
      <p className="revv-eyebrow">Estimate · {pricing.comparable_count} comparable listings</p>
      <p className="mt-2 text-2xl font-semibold text-white tabular">
        {money(pricing.low_nzd!)} – {money(pricing.high_nzd!)}
      </p>
      <p className={`mt-1 text-sm ${tone}`}>
        Your price {money(pricing.your_price_nzd!)} is {pricing.position} this range
        {pricing.position !== "within" && ` (${Math.abs(pricing.difference_pct ?? 0).toFixed(0)}% from the middle)`}.
      </p>
      <PriceRange pricing={pricing} />
      {pricing.comparables && pricing.your_mileage_km !== undefined && (
        <section className="mt-6" aria-label="Your price against comparable listings">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Market position</h3>
          <MarketScatter
            comparables={pricing.comparables}
            yourPrice={pricing.your_price_nzd!}
            yourKm={pricing.your_mileage_km}
            yourYear={pricing.your_year!}
            low={pricing.low_nzd!}
            high={pricing.high_nzd!}
            mid={pricing.mid_nzd!}
          />
        </section>
      )}
      {pricing.uses_demo_listings && (
        <p className="mt-4 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          Includes demo listings, which are not for sale. Treat this as illustrative only.
        </p>
      )}
      <h3 className="mt-6 text-xs font-semibold uppercase tracking-wider text-slate-400">Why this range</h3>
      <ul className="mt-2 space-y-2 text-sm leading-6 text-slate-300">
        {pricing.reasons?.map((reason) => (
          <li key={reason} className="flex gap-2">
            <span aria-hidden="true" className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-blue-400" />
            {reason}
          </li>
        ))}
      </ul>
      <details className="mt-5 rounded-xl border border-white/10 bg-white/[0.02]">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-200">Comparable listings</summary>
        <ul className="divide-y divide-white/5 px-4 pb-2">
          {pricing.comparables?.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <Link href={`/cars/${item.id}`} className="min-w-0 truncate text-slate-200 hover:text-blue-300">
                {item.title}
                {item.is_demo && <span className="ml-2 text-[10px] font-bold text-amber-300">DEMO</span>}
              </Link>
              <span className="shrink-0 text-xs text-slate-400 tabular">
                {item.mileage_km.toLocaleString("en-NZ")} km · {money(item.price_nzd)}
              </span>
            </li>
          ))}
        </ul>
      </details>
      <p className="mt-5 text-xs leading-5 text-slate-500">{pricing.disclaimer}</p>
    </div>
  );
}

function DescriptionTab({ listing, onSaved }: { listing: ToolsListing; onSaved: () => void }) {
  const [tone, setTone] = useState<"standard" | "short">("standard");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [text, setText] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState<"draft" | "save" | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function generate() {
    setBusy("draft");
    setError("");
    setSaved(false);
    try {
      const data = await request<Draft>(`/api/v1/seller/listings/${listing.vehicle_id}/description-draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tone }),
      });
      setDraft(data);
      setText(data.draft);
      setReviewed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't write a draft.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!reviewed || !text.trim()) return;
    setBusy("save");
    setError("");
    try {
      await request(`/api/v1/cars/${listing.vehicle_id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description: text.trim() }),
      });
      setSaved(true);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the description.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <p className="text-sm leading-6 text-slate-400">
        Writes a draft from the details recorded on this listing only. It never adds equipment, condition or history,
        and nothing is saved until you review it.
      </p>
      {listing.is_demo && (
        <p className="mt-3 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          This is a demo listing. Drafts always start with its “DEMO — NOT FOR SALE” notice; keep it if you save.
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div role="radiogroup" aria-label="Length" className="revv-glass inline-flex rounded-xl p-1">
          {(["standard", "short"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={tone === value}
              onClick={() => setTone(value)}
              className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${tone === value ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`}
            >
              {value === "standard" ? "Standard" : "Short"}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={generate}
          disabled={busy !== null}
          className="min-h-11 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
        >
          {busy === "draft" ? "Writing…" : draft ? "Write again" : "Write a draft"}
        </button>
      </div>

      {error && <p role="alert" className="mt-4 rounded-xl border border-red-400/30 bg-red-500/10 p-3 text-sm text-red-200">{error}</p>}

      {draft && (
        <div className="mt-5">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="draft-text" className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Draft · review and edit
            </label>
            <span className="text-[11px] text-slate-500">{draft.provider === "claude" ? "Written with Claude" : "Standard template"}</span>
          </div>
          {draft.notice && <p className="mt-2 text-xs text-amber-200">{draft.notice}</p>}
          <textarea
            id="draft-text"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setSaved(false);
            }}
            rows={9}
            maxLength={10000}
            className="mt-2 w-full rounded-xl border border-white/10 bg-[#0a1220] p-3 text-sm leading-6 text-slate-100 outline-none focus:border-blue-400/60"
          />
          {draft.warnings.map((warning) => (
            <p key={warning} className="mt-2 text-xs text-amber-200">{warning}</p>
          ))}
          {draft.missing_fields.length > 0 && (
            <p className="mt-2 text-xs leading-5 text-slate-400">
              Not on the listing, so left out: {draft.missing_fields.join(", ")}.{" "}
              <Link href={`/my-listings/${listing.vehicle_id}/edit`} className="font-semibold text-blue-300 hover:text-white">
                Add details
              </Link>
            </p>
          )}
          <p className="mt-3 text-xs leading-5 text-slate-500">{draft.guidance}</p>
          <label className="mt-4 flex items-start gap-3 text-sm text-slate-200">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(event) => setReviewed(event.target.checked)}
              className="mt-1 h-4 w-4 accent-blue-500"
            />
            I’ve checked this description against the car and it’s accurate.
          </label>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={save}
              disabled={!reviewed || !text.trim() || busy !== null}
              className="min-h-11 rounded-xl bg-white px-5 text-sm font-semibold text-slate-900 hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy === "save" ? "Saving…" : "Save to listing"}
            </button>
            {saved && <p role="status" className="text-sm text-emerald-300">Saved to your listing.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ListingToolsPanel({
  listing,
  initialTab,
  onClose,
  onSaved,
}: {
  listing: ToolsListing;
  initialTab: "pricing" | "description";
  onClose: () => void;
  onSaved: () => void;
}) {
  const [tab, setTab] = useState(initialTab);
  const dialog = useRef<HTMLDivElement>(null);
  // The parent passes a new onClose on every render; keep the latest in a ref so
  // the mount effect below runs once (re-running it would steal focus mid-typing).
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const close = useCallback(() => onCloseRef.current(), []);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        return;
      }
      // Keep keyboard focus inside the dialog while it is open.
      if (event.key !== "Tab" || !dialog.current) return;
      const focusable = [
        ...dialog.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea, input, select, summary, [tabindex]:not([tabindex="-1"])'
        ),
      ].filter((element) => element.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialog.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !dialog.current.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [close]);

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6">
      <button type="button" aria-label="Close" onClick={close} className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="listing-tools-title"
        tabIndex={-1}
        className="revv-card relative flex max-h-[92svh] w-full max-w-2xl flex-col rounded-t-3xl outline-none sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 pb-4 pt-5 sm:px-7">
          <div className="min-w-0">
            <p className="revv-eyebrow">Listing tools</p>
            <h2 id="listing-tools-title" className="mt-1 truncate text-lg font-semibold text-white">{listing.title}</h2>
          </div>
          <button
            type="button"
            onClick={close}
            className="revv-glass flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-300 hover:text-white"
            aria-label="Close listing tools"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div role="tablist" aria-label="Listing tools" className="flex gap-1 px-5 pt-4 sm:px-7">
          {([["pricing", "Price guidance"], ["description", "Description writer"]] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={`min-h-10 rounded-xl px-4 text-sm font-semibold ${tab === value ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="overflow-y-auto px-5 pb-7 pt-5 sm:px-7" role="tabpanel">
          {tab === "pricing" ? <PricingTab listing={listing} /> : <DescriptionTab listing={listing} onSaved={onSaved} />}
        </div>
      </div>
    </div>
  );
}
