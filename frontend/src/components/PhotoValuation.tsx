"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiError, money, request } from "@/lib/api";

/* Upload photos of a car; Claude reads make/model/condition, REVV's market data
   sets the price. In trade-in mode (approved dealers) it also works out a buy
   price and can save the appraisal. Photos are never stored by REVV. */

const MAX_PHOTOS = 6;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

type Issue = { area: string; description: string; severity: "minor" | "moderate" | "major" };
type Comparable = { id: number; title: string; year: number; mileage_km: number; price_nzd: number };
export type ValuationResult = {
  ok: boolean;
  reason?: string;
  ai_used?: boolean;
  vehicle?: { make: string | null; model: string | null; year: number | null; mileage_km: number | null; body_type: string | null; colour: string | null };
  identified_from_photos?: { confidence: string | null };
  condition?: string;
  issues?: Issue[];
  photo_tips?: string[];
  notes: string[];
  valuation?:
    | { available: false; reason: string }
    | { available: true; low_nzd: number; mid_nzd: number; high_nzd: number; basis: string; comparable_count: number; reasons: string[]; comparables: Comparable[] }
    | null;
  trade_in?: {
    expected_retail_nzd: number; margin_pct: number; margin_nzd: number; reconditioning_nzd: number;
    reconditioning: { item: string; severity: string; allowance_nzd: number }[];
    suggested_offer_nzd: number; opening_offer_nzd: number; working: string; note: string;
  } | null;
  disclaimer?: string;
  saved_id?: number;
};

const SEVERITY: Record<Issue["severity"], string> = {
  minor: "border-amber-300/30 bg-amber-300/10 text-amber-100",
  moderate: "border-orange-400/30 bg-orange-400/10 text-orange-100",
  major: "border-red-400/40 bg-red-500/10 text-red-100",
};

type Photo = { file: File; url: string };

export default function PhotoValuation({ mode = "estimate", onSaved }: { mode?: "estimate" | "trade_in"; onSaved?: () => void }) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [details, setDetails] = useState({ make: "", model: "", year: "", mileage_km: "", margin_pct: "15", save_label: "" });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ValuationResult | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const urls = useRef<string[]>([]);

  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  function addFiles(list: FileList | null) {
    if (!list) return;
    setProblem(null);
    const next: Photo[] = [];
    for (const file of Array.from(list)) {
      if (!TYPES.includes(file.type)) { setProblem(`${file.name} isn't a JPG, PNG or WEBP photo.`); continue; }
      if (file.size > MAX_BYTES) { setProblem(`${file.name} is over 5 MB.`); continue; }
      const url = URL.createObjectURL(file);
      urls.current.push(url);
      next.push({ file, url });
    }
    setPhotos((old) => {
      const merged = [...old, ...next];
      if (merged.length > MAX_PHOTOS) setProblem(`Up to ${MAX_PHOTOS} photos. The extra ones weren't added.`);
      return merged.slice(0, MAX_PHOTOS);
    });
    if (input.current) input.current.value = "";
  }

  function remove(index: number) {
    setPhotos((old) => old.filter((_, position) => position !== index));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!photos.length) return setProblem("Add at least one photo of the car.");
    setBusy(true);
    setProblem(null);
    setResult(null);
    const form = new FormData();
    photos.forEach((photo) => form.append("photos", photo.file));
    for (const key of ["make", "model", "year", "mileage_km"] as const) if (details[key].trim()) form.append(key, details[key].trim());
    form.append("mode", mode);
    if (mode === "trade_in") {
      form.append("margin_pct", details.margin_pct);
      if (details.save_label.trim()) form.append("save_label", details.save_label.trim());
    }
    try {
      const data = await request<ValuationResult>("/api/v1/valuations", { method: "POST", body: form });
      setResult(data);
      if (data.saved_id) onSaved?.();
    } catch (error) {
      setProblem(error instanceof ApiError && error.status === 429
        ? "You've reached today's valuation limit. Try again tomorrow."
        : error instanceof Error ? error.message : "The valuation couldn't be completed.");
    } finally {
      setBusy(false);
    }
  }

  const field = "mt-1.5 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-blue-400/60 focus:outline-none";

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <form onSubmit={submit} className="revv-card rounded-3xl p-6 sm:p-8" aria-busy={busy}>
        <h2 className="text-lg font-semibold">{mode === "trade_in" ? "Appraise a trade-in" : "Photos of your car"}</h2>
        <p className="mt-1 text-sm leading-6 text-slate-400">
          Up to {MAX_PHOTOS} photos: front, back, both sides, interior and odometer work best. Photos are checked by AI and then
          discarded. REVV never stores them.
        </p>

        <div className="mt-5 grid grid-cols-3 gap-3">
          {photos.map((photo, index) => (
            <div key={photo.url} className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-white/10">
              {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
              <img src={photo.url} alt={`Photo ${index + 1}`} className="h-full w-full object-cover" />
              <button type="button" onClick={() => remove(index)} aria-label={`Remove photo ${index + 1}`}
                className="absolute right-1.5 top-1.5 rounded-full bg-black/70 px-2 py-0.5 text-xs text-white hover:bg-red-600">✕</button>
            </div>
          ))}
          {photos.length < MAX_PHOTOS && (
            <button type="button" onClick={() => input.current?.click()}
              className="flex aspect-[4/3] flex-col items-center justify-center rounded-xl border border-dashed border-white/20 text-sm text-slate-300 hover:border-blue-400/60 hover:text-white">
              <span aria-hidden="true" className="text-2xl leading-none">+</span>
              <span className="mt-1">Add photos</span>
            </button>
          )}
        </div>
        <input ref={input} type="file" accept={TYPES.join(",")} multiple className="sr-only" onChange={(event) => addFiles(event.target.files)} aria-label="Choose car photos" />

        <fieldset className="mt-6">
          <legend className="text-sm font-semibold text-slate-200">Details (optional, but they make it more accurate)</legend>
          <div className="mt-2 grid grid-cols-2 gap-3">
            <label className="text-xs text-slate-400">Make<input className={field} value={details.make} maxLength={60} placeholder="Toyota" onChange={(e) => setDetails({ ...details, make: e.target.value })} /></label>
            <label className="text-xs text-slate-400">Model<input className={field} value={details.model} maxLength={60} placeholder="Corolla" onChange={(e) => setDetails({ ...details, model: e.target.value })} /></label>
            <label className="text-xs text-slate-400">Year<input className={field} value={details.year} inputMode="numeric" maxLength={4} placeholder="2019" onChange={(e) => setDetails({ ...details, year: e.target.value.replace(/\D/g, "") })} /></label>
            <label className="text-xs text-slate-400">Kilometres<input className={field} value={details.mileage_km} inputMode="numeric" maxLength={9} placeholder="85000" onChange={(e) => setDetails({ ...details, mileage_km: e.target.value.replace(/\D/g, "") })} /></label>
          </div>
        </fieldset>

        {mode === "trade_in" && (
          <fieldset className="mt-5 grid grid-cols-2 gap-3">
            <legend className="sr-only">Dealer settings</legend>
            <label className="text-xs text-slate-400">Target margin (%)
              <input className={field} value={details.margin_pct} inputMode="numeric" maxLength={2} onChange={(e) => setDetails({ ...details, margin_pct: e.target.value.replace(/\D/g, "") })} />
            </label>
            <label className="text-xs text-slate-400">Save as (optional)
              <input className={field} value={details.save_label} maxLength={80} placeholder="e.g. J. Smith trade" onChange={(e) => setDetails({ ...details, save_label: e.target.value })} />
            </label>
          </fieldset>
        )}

        {problem && <p role="alert" className="mt-4 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100">{problem}</p>}

        <button type="submit" disabled={busy || !photos.length}
          className="revv-btn-primary revv-press mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-xl px-5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50">
          {busy ? "Inspecting photos…" : mode === "trade_in" ? "Appraise trade-in" : "Get my estimate"}
        </button>
      </form>

      <section aria-live="polite" aria-label="Valuation result">
        {busy && (
          <div className="space-y-4" role="status">
            <div className="revv-skeleton h-40 rounded-3xl" />
            <div className="revv-skeleton h-28 rounded-3xl opacity-60" />
            <span className="sr-only">Inspecting your photos</span>
          </div>
        )}
        {!busy && !result && (
          <div className="revv-card flex h-full min-h-64 flex-col justify-center rounded-3xl p-8 text-center text-sm leading-6 text-slate-400">
            <p className="text-base font-semibold text-slate-200">How it works</p>
            <p className="mx-auto mt-2 max-w-sm">AI identifies the car and checks the visible condition in your photos. The price comes from similar cars
              listed on REVV, adjusted for age, kilometres and condition. AI never makes up the price.</p>
          </div>
        )}
        {!busy && result && <ResultCard result={result} />}
      </section>
    </div>
  );
}

function ResultCard({ result }: { result: ValuationResult }) {
  if (!result.ok) {
    return <div role="alert" className="revv-card rounded-3xl p-8 text-sm text-amber-100">{result.reason}</div>;
  }
  const vehicle = result.vehicle;
  const title = [vehicle?.year, vehicle?.make, vehicle?.model].filter(Boolean).join(" ") || "Your vehicle";
  const valuation = result.valuation;
  return (
    <div className="space-y-5">
      <div className="revv-card rounded-3xl p-6 sm:p-8">
        <p className="revv-eyebrow">{result.ai_used ? "Identified from your photos" : "From your details"}</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">{title}</h2>
        <p className="mt-1 text-sm text-slate-400">
          {[vehicle?.colour, vehicle?.body_type, vehicle?.mileage_km != null ? `${vehicle.mileage_km.toLocaleString("en-NZ")} km` : null].filter(Boolean).join(" · ")}
          {result.identified_from_photos?.confidence && result.ai_used ? ` · ${result.identified_from_photos.confidence} confidence` : ""}
        </p>
        {valuation?.available ? (
          <div className="mt-6">
            <p className="text-sm text-slate-400">Estimated value</p>
            <p className="mt-1 text-4xl font-semibold tracking-[-0.03em] text-white">{money(valuation.mid_nzd)}</p>
            <p className="mt-1 text-sm text-slate-300">Likely range {money(valuation.low_nzd)} – {money(valuation.high_nzd)}</p>
            <ul className="mt-4 space-y-1.5 text-sm leading-6 text-slate-400">
              {valuation.reasons.map((reason) => <li key={reason}>• {reason}</li>)}
            </ul>
          </div>
        ) : valuation ? (
          <p className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-300">{valuation.reason}</p>
        ) : null}
        {result.condition && result.condition !== "unknown" && (
          <p className="mt-5 text-sm"><span className="text-slate-400">Visible condition: </span><span className="font-semibold capitalize text-white">{result.condition}</span></p>
        )}
      </div>

      {result.trade_in && (
        <div className="revv-card rounded-3xl border border-emerald-400/20 p-6 sm:p-8">
          <p className="revv-eyebrow">Dealer trade-in</p>
          <div className="mt-3 flex flex-wrap items-end gap-x-8 gap-y-3">
            <div><p className="text-sm text-slate-400">Suggested offer</p><p className="text-3xl font-semibold text-emerald-200">{money(result.trade_in.suggested_offer_nzd)}</p></div>
            <div><p className="text-sm text-slate-400">Opening offer</p><p className="text-xl font-semibold text-white">{money(result.trade_in.opening_offer_nzd)}</p></div>
          </div>
          <p className="mt-4 rounded-xl bg-white/[0.04] px-4 py-3 font-mono text-xs leading-6 text-slate-200">{result.trade_in.working}</p>
          {result.trade_in.reconditioning.length > 0 && (
            <ul className="mt-4 space-y-1 text-sm text-slate-300">
              {result.trade_in.reconditioning.map((line, index) => (
                <li key={`${line.item}-${index}`} className="flex justify-between gap-4"><span>{line.item}</span><span className="text-slate-400">{money(line.allowance_nzd)}</span></li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs leading-5 text-slate-500">{result.trade_in.note}</p>
          {result.saved_id && <p className="mt-3 text-sm text-emerald-200">Saved to your appraisals.</p>}
        </div>
      )}

      {!!result.issues?.length && (
        <div className="revv-card rounded-3xl p-6">
          <h3 className="text-sm font-semibold">Visible issues</h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {result.issues.map((issue, index) => (
              <li key={`${issue.area}-${index}`} className={`rounded-full border px-3 py-1 text-xs ${SEVERITY[issue.severity]}`}>
                <span className="font-semibold">{issue.area}:</span> {issue.description}
              </li>
            ))}
          </ul>
        </div>
      )}

      {valuation?.available && valuation.comparables.length > 0 && (
        <div className="revv-card rounded-3xl p-6">
          <h3 className="text-sm font-semibold">Compared with {valuation.comparable_count} listings ({valuation.basis})</h3>
          <ul className="mt-3 divide-y divide-white/5 text-sm">
            {valuation.comparables.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-4 py-2">
                <Link href={`/cars/${item.id}`} className="text-blue-300 hover:text-blue-200">{item.title}</Link>
                <span className="text-slate-400">{item.mileage_km.toLocaleString("en-NZ")} km · {money(item.price_nzd)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(!!result.photo_tips?.length || result.notes.length > 0) && (
        <ul className="space-y-1.5 px-2 text-xs leading-5 text-slate-400">
          {result.notes.map((note) => <li key={note}>ⓘ {note}</li>)}
          {result.photo_tips?.map((tip) => <li key={tip}>📷 {tip}</li>)}
        </ul>
      )}
      {result.disclaimer && <p className="px-2 text-xs leading-5 text-slate-500">{result.disclaimer}</p>}
    </div>
  );
}
