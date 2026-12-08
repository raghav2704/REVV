"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import PhotoValuation, { type ValuationResult } from "@/components/PhotoValuation";
import SignInRequired from "@/components/SignInRequired";
import { ApiError, money, postJson, request } from "@/lib/api";

type Status = "none" | "pending" | "approved" | "rejected" | "suspended";
type Profile = { business_name: string; trader_number: string; region: string; contact_phone: string; note: string; applied_at: string };
type StatusResponse = { status: Status; profile: Profile | null; regions: string[] };
type Appraisal = { id: number; label: string; created_at: string; result: ValuationResult };

const PERKS = [
  ["AI trade-in appraisal", "Photograph a trade-in and get a suggested buy price: expected retail, minus your margin, minus a reconditioning allowance for every visible issue."],
  ["Saved appraisals", "Keep a history of appraisals to compare offers and follow up with customers."],
  ["Verified dealer badge", "Your business name and region on every listing, so buyers know they're dealing with a registered trader."],
  ["Higher AI limits", "60 photo appraisals a day, against 5 for private sellers."],
];

export default function DealerHub() {
  const [state, setState] = useState<"loading" | "out" | "error" | "ready">("loading");
  const [info, setInfo] = useState<StatusResponse | null>(null);

  const load = useCallback(async () => {
    try {
      setInfo(await request<StatusResponse>("/api/v1/dealer/status"));
      setState("ready");
    } catch (error) {
      setState(error instanceof ApiError && error.status === 401 ? "out" : "error");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: loads dealer status on mount
    void load();
  }, [load]);

  return (
    <main className="min-h-screen px-5 py-14 text-white sm:px-8">
      <div className="mx-auto max-w-6xl">
        <p className="revv-eyebrow">REVV for dealers</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.04em] sm:text-5xl"><span className="revv-gradient-text">Dealer mode</span></h1>
        <p className="mt-3 text-sm text-slate-400">
          Run a team? <Link href="/dealer/dealerships" className="text-blue-300 hover:text-blue-200">Manage your dealerships, branches and staff →</Link>
        </p>

        {state === "loading" && <div className="revv-skeleton mt-10 h-72 rounded-3xl" role="status"><span className="sr-only">Loading</span></div>}
        {state === "out" && <div className="mt-10"><SignInRequired what="dealer mode" detail="Sign in, then apply with your Motor Vehicle Traders Register number." /></div>}
        {state === "error" && <p role="alert" className="revv-card mt-10 rounded-2xl p-6 text-sm text-red-100">Dealer mode couldn&apos;t load. Check your connection and reload.</p>}
        {state === "ready" && info && (info.status === "approved" ? <DealerTools profile={info.profile!} /> : <Onboarding info={info} onChange={load} />)}
      </div>
    </main>
  );
}

function Onboarding({ info, onChange }: { info: StatusResponse; onChange: () => void }) {
  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-2">
      <div>
        <p className="max-w-xl text-sm leading-7 text-slate-400">Tools for registered New Zealand motor vehicle traders, verified by the REVV team.</p>
        <ul className="mt-6 space-y-4">
          {PERKS.map(([title, detail]) => (
            <li key={title} className="revv-card rounded-2xl p-5">
              <p className="font-semibold">{title}</p>
              <p className="mt-1 text-sm leading-6 text-slate-400">{detail}</p>
            </li>
          ))}
        </ul>
      </div>
      <div>
        {info.status === "pending" && (
          <div className="revv-card rounded-3xl p-8" role="status">
            <p className="text-lg font-semibold">Application under review</p>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              We&apos;re checking {info.profile?.business_name} ({info.profile?.trader_number}) on the Motor Vehicle Traders Register.
              Dealer tools switch on here as soon as you&apos;re approved.
            </p>
          </div>
        )}
        {info.status === "suspended" && (
          <div role="alert" className="revv-card rounded-3xl p-8">
            <p className="text-lg font-semibold">Dealer account suspended</p>
            {info.profile?.note && <p className="mt-2 text-sm text-slate-300">Reason: {info.profile.note}</p>}
            <p className="mt-2 text-sm text-slate-400">Contact REVV support to restore it.</p>
          </div>
        )}
        {(info.status === "none" || info.status === "rejected") && <ApplyForm info={info} onDone={onChange} />}
      </div>
    </div>
  );
}

function ApplyForm({ info, onDone }: { info: StatusResponse; onDone: () => void }) {
  const previous = info.profile;
  const [form, setForm] = useState({
    business_name: previous?.business_name ?? "", trader_number: previous?.trader_number ?? "",
    region: previous?.region ?? "", contact_phone: previous?.contact_phone ?? "",
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const field = "mt-1.5 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white focus:border-blue-400/60 focus:outline-none";

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await postJson("/api/v1/dealer/apply", form);
      onDone();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The application couldn't be sent.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="revv-card rounded-3xl p-6 sm:p-8">
      <h2 className="text-lg font-semibold">{info.status === "rejected" ? "Apply again" : "Apply for a dealer account"}</h2>
      {info.status === "rejected" && previous?.note && (
        <p className="mt-2 rounded-xl border border-amber-300/30 bg-amber-300/10 px-4 py-3 text-sm text-amber-100">Previous application: {previous.note}</p>
      )}
      <div className="mt-5 space-y-4">
        <label className="block text-xs text-slate-400">Business name
          <input required minLength={2} maxLength={120} className={field} value={form.business_name} onChange={(e) => setForm({ ...form, business_name: e.target.value })} />
        </label>
        <label className="block text-xs text-slate-400">Motor Vehicle Traders Register number
          <input required className={field} placeholder="M123456" maxLength={12} value={form.trader_number}
            onChange={(e) => setForm({ ...form, trader_number: e.target.value.toUpperCase() })} />
        </label>
        <label className="block text-xs text-slate-400">Region
          <select required className={field} value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })}>
            <option value="" disabled>Choose a region</option>
            {info.regions.map((region) => <option key={region} value={region}>{region}</option>)}
          </select>
        </label>
        <label className="block text-xs text-slate-400">Business phone (optional)
          <input className={field} inputMode="tel" maxLength={30} value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} />
        </label>
      </div>
      {problem && <p role="alert" className="mt-4 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm text-red-100">{problem}</p>}
      <button type="submit" disabled={busy} className="revv-btn-primary revv-press mt-6 min-h-12 w-full rounded-xl text-sm font-semibold disabled:opacity-50">
        {busy ? "Sending…" : "Send application"}
      </button>
      <p className="mt-3 text-xs leading-5 text-slate-500">We check your number on the public Motor Vehicle Traders Register before approving.</p>
    </form>
  );
}

function DealerTools({ profile }: { profile: Profile }) {
  const [tab, setTab] = useState<"appraise" | "saved">("appraise");
  const [saved, setSaved] = useState<Appraisal[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const loadSaved = useCallback(async () => {
    try {
      setSaved((await request<{ data: Appraisal[] }>("/api/v1/dealer/appraisals")).data);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Saved appraisals couldn't load.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: loads saved appraisals on mount
    void loadSaved();
  }, [loadSaved]);

  async function remove(id: number) {
    try {
      await request(`/api/v1/dealer/appraisals/${id}`, { method: "DELETE" });
      setSaved((old) => old?.filter((item) => item.id !== id) ?? null);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That appraisal couldn't be deleted.");
    }
  }

  const tabClass = (active: boolean) =>
    `min-h-10 rounded-lg px-4 text-sm font-semibold ${active ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`;

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-slate-400">
          <span className="mr-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-xs font-semibold text-emerald-200">✓ Verified dealer</span>
          {profile.business_name} · {profile.region}
        </p>
        <div className="flex gap-1 rounded-xl border border-white/10 p-1" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "appraise"} className={tabClass(tab === "appraise")} onClick={() => setTab("appraise")}>Trade-in appraisal</button>
          <button type="button" role="tab" aria-selected={tab === "saved"} className={tabClass(tab === "saved")} onClick={() => setTab("saved")}>
            Saved{saved ? ` (${saved.length})` : ""}
          </button>
          <Link href="/seller-studio" className={tabClass(false) + " inline-flex items-center"}>Seller Studio →</Link>
        </div>
      </div>
      {problem && <p role="alert" className="mt-4 text-sm text-red-200">{problem}</p>}
      <div className="mt-8">
        {tab === "appraise" && <PhotoValuation mode="trade_in" onSaved={() => void loadSaved()} />}
        {tab === "saved" && (
          saved && saved.length === 0 ? (
            <p className="revv-card rounded-2xl p-8 text-center text-sm text-slate-400">No saved appraisals yet. Add a “Save as” name when you appraise a trade-in.</p>
          ) : (
            <ul className="space-y-3">
              {saved?.map((item) => {
                const vehicle = item.result.vehicle;
                const title = [vehicle?.year, vehicle?.make, vehicle?.model].filter(Boolean).join(" ") || "Vehicle";
                return (
                  <li key={item.id} className="revv-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
                    <div>
                      <p className="font-semibold">{item.label}</p>
                      <p className="mt-1 text-sm text-slate-400">{title} · {new Date(item.created_at).toLocaleDateString("en-NZ")}</p>
                    </div>
                    <div className="flex items-center gap-6">
                      {item.result.trade_in && (
                        <div className="text-right">
                          <p className="text-xs text-slate-400">Offer</p>
                          <p className="font-semibold text-emerald-200">{money(item.result.trade_in.suggested_offer_nzd)}</p>
                        </div>
                      )}
                      <button type="button" onClick={() => void remove(item.id)} aria-label={`Delete appraisal ${item.label}`}
                        className="min-h-10 rounded-lg border border-white/15 px-4 text-sm text-slate-300 hover:border-red-400/40 hover:text-red-200">Delete</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        )}
      </div>
    </div>
  );
}
