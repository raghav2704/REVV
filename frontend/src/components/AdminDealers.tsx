"use client";

import { useCallback, useEffect, useState } from "react";

type Dealer = {
  user_id: number;
  business_name: string;
  trader_number: string;
  region: string;
  contact_phone: string;
  applied_at: string;
  full_name: string;
  email: string;
};
type View = "pending" | "approved" | "suspended";
type Decision = "approved" | "rejected" | "suspended";

const REGISTER_URL = "https://motortraders.mbie.govt.nz/search-the-register";

export default function AdminDealers() {
  const [view, setView] = useState<View>("pending");
  const [dealers, setDealers] = useState<Dealer[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async (status: View) => {
    try {
      setDealers(null);
      const response = await fetch(`/api/v1/admin/dealers?status=${status}`, { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error();
      setDealers((await response.json()).data as Dealer[]);
      setError("");
    } catch {
      setError("Dealer applications couldn’t be loaded.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: loads the queue when the tab changes
    void load(view);
  }, [load, view]);

  async function decide(dealer: Dealer, status: Decision) {
    let note = "";
    if (status !== "approved") {
      note = window.prompt(`Reason shown to ${dealer.business_name} (optional):`) ?? "";
    }
    setBusy(dealer.user_id);
    try {
      const response = await fetch(`/api/v1/admin/dealers/${dealer.user_id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, note: note.slice(0, 500) }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(typeof data?.detail === "string" ? data.detail : "That dealer couldn’t be updated.");
      }
      setDealers((old) => old?.filter((item) => item.user_id !== dealer.user_id) ?? null);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That dealer couldn’t be updated.");
    } finally {
      setBusy(null);
    }
  }

  const actions: Record<View, [Decision, string, string][]> = {
    pending: [["approved", "Approve", "bg-emerald-600 text-white"], ["rejected", "Reject", "border border-white/15 text-slate-200"]],
    approved: [["suspended", "Suspend", "border border-red-400/30 text-red-200"]],
    suspended: [["approved", "Restore", "bg-blue-600 text-white"]],
  };

  return (
    <section className="mt-12" aria-labelledby="dealers-heading">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="dealers-heading" className="text-2xl font-bold">Dealer accounts</h2>
          <p className="mt-2 text-sm text-slate-400">
            Check each trader number on the{" "}
            <a href={REGISTER_URL} target="_blank" rel="noopener noreferrer" className="text-blue-300 hover:text-blue-200">Motor Vehicle Traders Register</a>{" "}
            before approving.
          </p>
        </div>
        <div className="flex gap-1 rounded-xl border border-white/10 p-1" role="tablist" aria-label="Dealer status">
          {(["pending", "approved", "suspended"] as View[]).map((status) => (
            <button key={status} type="button" role="tab" aria-selected={view === status} onClick={() => setView(status)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${view === status ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`}>
              {status}
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
      {dealers === null && !error && <div className="revv-skeleton mt-6 h-24 rounded-2xl" />}
      {dealers?.length === 0 && <p className="mt-6 text-sm text-slate-400">No {view} dealers.</p>}
      {dealers && dealers.length > 0 && (
        <ul className="mt-6 space-y-3">
          {dealers.map((dealer) => (
            <li key={dealer.user_id} className="revv-card flex flex-wrap items-start justify-between gap-4 rounded-2xl p-5">
              <div className="min-w-0">
                <p className="font-semibold text-white">{dealer.business_name}</p>
                <p className="mt-1 text-sm text-slate-300">
                  <span className="font-mono">{dealer.trader_number}</span> · {dealer.region}
                  {dealer.contact_phone ? ` · ${dealer.contact_phone}` : ""}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {dealer.full_name} ({dealer.email}) · applied {new Date(dealer.applied_at).toLocaleDateString("en-NZ")}
                </p>
              </div>
              <div className="flex gap-2">
                {actions[view].map(([status, label, style]) => (
                  <button key={status} type="button" disabled={busy === dealer.user_id} onClick={() => void decide(dealer, status)}
                    className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 ${style}`}>{label}</button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
