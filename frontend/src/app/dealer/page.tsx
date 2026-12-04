"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import SignInRequired from "@/components/SignInRequired";
import { ApiError, postJson, request } from "@/lib/api";
import StatusBadge from "@/components/dealer/StatusBadge";

type Org = { id: number; name: string; status: string; role: string; role_label: string };

export default function DealerHome() {
  const router = useRouter();
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "error">("loading");
  const [name, setName] = useState("");
  const [nzbn, setNzbn] = useState("");
  const [mvtr, setMvtr] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    request<{ data: Org[] }>("/api/v1/dealers/organisations/mine")
      .then((result) => {
        setOrgs(result.data);
        setState("ready");
      })
      .catch((failure) => setState(failure instanceof ApiError && failure.status === 401 ? "signed-out" : "error"));
  }, []);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const org = await postJson<{ id: number }>("/api/v1/dealers/organisations", {
        name: name.trim(),
        ...(nzbn.trim() ? { nzbn: nzbn.replace(/\s/g, "") } : {}),
        ...(mvtr.trim() ? { mvtr_number: mvtr.trim() } : {}),
      });
      router.push(`/dealer/${org.id}`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The dealership couldn't be created.");
      setBusy(false);
    }
  }

  const input = "mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-[#081426] px-4 text-sm text-white focus:border-blue-400 focus:outline-none";
  return (
    <main className="min-h-screen px-5 py-12 text-white sm:px-8">
      <div className="mx-auto max-w-4xl">
        <p className="text-[10px] font-bold uppercase tracking-[.22em] text-blue-400">REVV for dealers</p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight">Your dealerships</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">
          Run your yard on REVV: branches, staff with the right access, shared inventory and an activity log. New
          dealerships are checked by REVV before their listings go live.
        </p>

        {state === "loading" && <p className="mt-8 text-slate-400">Loading…</p>}
        {state === "error" && <p role="alert" className="mt-8 text-red-300">Dealerships couldn’t be loaded. Refresh to try again.</p>}
        {state === "signed-out" && (
          <div className="mt-8">
            <SignInRequired what="your dealerships" detail="Set up your dealership, add branches and staff, and manage stock together." />
          </div>
        )}

        {state === "ready" && orgs && (
          <>
            {orgs.length > 0 && (
              <ul className="mt-8 grid gap-3 sm:grid-cols-2">
                {orgs.map((org) => (
                  <li key={org.id}>
                    <Link href={`/dealer/${org.id}`} className="revv-card block rounded-2xl p-5 transition hover:border-blue-400/40">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-lg font-semibold">{org.name}</p>
                        <StatusBadge status={org.status} />
                      </div>
                      <p className="mt-2 text-xs text-slate-400">Your role: {org.role_label}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            <section className="revv-card mt-8 rounded-2xl p-6" aria-labelledby="new-dealer">
              <h2 id="new-dealer" className="text-lg font-semibold">Set up a dealership</h2>
              <p className="mt-1 text-sm text-slate-400">You’ll be the owner. Add your NZBN and Motor Vehicle Traders Register number to speed up verification.</p>
              <form onSubmit={create} className="mt-5 grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label htmlFor="dealer-name" className="text-xs font-semibold text-slate-300">Trading name</label>
                  <input id="dealer-name" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={input} />
                </div>
                <div>
                  <label htmlFor="dealer-nzbn" className="text-xs font-semibold text-slate-300">NZBN (13 digits, optional)</label>
                  <input id="dealer-nzbn" inputMode="numeric" pattern="[0-9 ]{13,16}" value={nzbn} onChange={(e) => setNzbn(e.target.value)} className={input} />
                </div>
                <div>
                  <label htmlFor="dealer-mvtr" className="text-xs font-semibold text-slate-300">MVTR number (optional)</label>
                  <input id="dealer-mvtr" maxLength={20} value={mvtr} onChange={(e) => setMvtr(e.target.value)} className={input} />
                </div>
                {error && <p role="alert" className="text-sm text-red-300 sm:col-span-2">{error}</p>}
                <div className="sm:col-span-2">
                  <button type="submit" disabled={busy || name.trim().length < 2} className="min-h-11 rounded-xl bg-blue-600 px-5 text-sm font-semibold hover:bg-blue-500 disabled:opacity-50">
                    {busy ? "Creating…" : "Create dealership"}
                  </button>
                </div>
              </form>
            </section>
          </>
        )}
      </div>
    </main>
  );
}
