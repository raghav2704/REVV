"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import AlertFromText from "@/components/AlertFromText";

type Search = { id: number; name: string; query: string; checked_at: string; new_matches: number | null };

const LABELS: Record<string, (v: string) => string> = {
  max: (v) => `Up to NZ$${Number(v).toLocaleString("en-NZ")}`,
  min: (v) => `From NZ$${Number(v).toLocaleString("en-NZ")}`,
  body: (v) => v, fuel: (v) => v, trans: (v) => v, drive: (v) => v, loc: (v) => v,
  year: (v) => `${v}+`, km: (v) => `≤ ${Number(v).toLocaleString("en-NZ")} km`, seats: (v) => `${v}+ seats`,
  mk: (v) => v.replaceAll(",", ", "), md: (v) => v.replaceAll(",", ", "),
  xmk: (v) => `Not ${v.replaceAll(",", ", ")}`, xfuel: (v) => `No ${v.replaceAll(",", ", ")}`,
};

function describeQuery(query: string) {
  const params = new URLSearchParams(query);
  return Object.keys(LABELS).filter((key) => params.get(key)).map((key) => LABELS[key](params.get(key)!));
}

export default function SavedSearches() {
  const router = useRouter();
  const [searches, setSearches] = useState<Search[] | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "login" | "error">("loading");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/saved-searches", { credentials: "include", cache: "no-store" });
      if (response.status === 401) return setState("login");
      if (!response.ok) throw new Error();
      setSearches((await response.json()).searches as Search[]);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: loads saved searches on mount
    void load();
  }, [load]);

  async function open(search: Search) {
    await fetch(`/api/v1/saved-searches/${search.id}/seen`, { method: "POST", credentials: "include" }).catch(() => null);
    router.push(`/ai-car-finder?${search.query}`);
  }
  async function remove(search: Search) {
    const response = await fetch(`/api/v1/saved-searches/${search.id}`, { method: "DELETE", credentials: "include" });
    if (response.ok) setSearches((old) => old?.filter((item) => item.id !== search.id) ?? null);
  }

  return (
    <main className="min-h-screen px-5 py-14 text-white sm:px-8">
      <div className="mx-auto max-w-4xl">
        <p className="revv-eyebrow">Smart Car Finder</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.04em] sm:text-5xl">
          <span className="revv-gradient-text">Saved searches</span>
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-7 text-slate-400">
          We count new REVV listings that meet each search’s hard limits since you last opened it.
          Your free-text descriptions are never saved.
        </p>

        {state === "loading" && <div className="revv-skeleton mt-10 h-28 rounded-2xl" />}
        {state === "login" && (
          <div className="revv-card mt-10 rounded-2xl p-8">
            <p className="text-slate-300">Log in to see your saved searches.</p>
            <Link href="/login" className="revv-btn-primary mt-5 inline-flex rounded-xl px-5 py-3 text-sm font-semibold">Log in</Link>
          </div>
        )}
        {state === "error" && <p role="alert" className="mt-10 text-red-300">Saved searches couldn’t be loaded. Please try again.</p>}
        {state === "ready" && <AlertFromText onSaved={() => void load()} />}
        {state === "ready" && searches?.length === 0 && (
          <div className="revv-card mt-10 rounded-2xl p-8">
            <p className="text-slate-300">No saved searches yet.</p>
            <Link href="/ai-car-finder" className="revv-btn-primary mt-5 inline-flex rounded-xl px-5 py-3 text-sm font-semibold">Start a search ↗</Link>
          </div>
        )}
        {state === "ready" && searches && searches.length > 0 && (
          <ul className="mt-10 space-y-4">
            {searches.map((search) => (
              <li key={search.id} className="revv-card flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-lg font-semibold">{search.name}</h2>
                    {search.new_matches ? (
                      <span className="rounded-full bg-cyan-400/15 px-2.5 py-1 text-xs font-semibold text-cyan-200">
                        {search.new_matches} new {search.new_matches === 1 ? "match" : "matches"}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500">No new matches</span>
                    )}
                  </div>
                  <p className="mt-2 flex flex-wrap gap-1.5">
                    {describeQuery(search.query).map((chip) => (
                      <span key={chip} className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-slate-300">{chip}</span>
                    ))}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => void open(search)} className="revv-btn-primary min-h-10 rounded-lg px-4 text-sm font-semibold">Open</button>
                  <button type="button" onClick={() => void remove(search)} aria-label={`Delete saved search ${search.name}`}
                    className="min-h-10 rounded-lg border border-white/15 px-4 text-sm text-slate-300 hover:border-red-400/40 hover:text-red-200">Delete</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
