"use client";

import { useCallback, useEffect, useState } from "react";
import { postJson, request } from "@/lib/api";

type Org = {
  id: number; name: string; nzbn: string | null; mvtr_number: string | null; status: string;
  status_note: string | null; created_at: string; created_by_name: string | null; created_by_email: string | null;
};
type Filter = "pending" | "verified" | "suspended" | "rejected";

/* REVV admins review dealerships: verify, decline or suspend (with a note). */
export default function AdminDealerQueue() {
  const [filter, setFilter] = useState<Filter>("pending");
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    try {
      setOrgs((await request<{ data: Org[] }>(`/api/v1/dealers/admin/organisations?status=${filter}`)).data);
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : "Couldn't load dealerships.");
      setOrgs([]);
    }
  }, [filter]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(first);
  }, [load]);

  async function review(org: Org, status: "verified" | "rejected" | "suspended") {
    const verb = status === "verified" ? "Verify" : status === "rejected" ? "Decline" : "Suspend";
    const warning = status === "verified" ? "" : " Its active listings will be withdrawn.";
    if (!window.confirm(`${verb} ${org.name}?${warning}`)) return;
    try {
      await postJson(`/api/v1/dealers/admin/organisations/${org.id}/review`, { status, note: notes[org.id]?.trim() || null });
      setMessage(`${org.name}: ${status}.`);
      await load();
    } catch (failure) {
      setMessage(failure instanceof Error ? failure.message : "That didn't work.");
    }
  }

  return (
    <section className="mt-10" aria-labelledby="dealer-queue">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="dealer-queue" className="text-2xl font-black">Dealership verification</h2>
        <div className="flex gap-1" role="group" aria-label="Filter dealerships">
          {(["pending", "verified", "suspended", "rejected"] as Filter[]).map((key) => (
            <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key}
              className={`min-h-10 rounded-full px-3.5 text-xs font-semibold capitalize ${filter === key ? "bg-blue-600 text-white" : "border border-white/15 text-slate-300 hover:bg-white/5"}`}>
              {key}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-2 text-sm text-slate-400">Check the NZBN on the NZ Business Number register and the MVTR number on the Motor Vehicle Traders Register before verifying.</p>
      {message && <p role="status" className="mt-3 text-sm text-blue-200">{message}</p>}
      {orgs === null ? <p className="mt-5 text-slate-400">Loading…</p> : orgs.length === 0 ? (
        <p className="mt-5 text-sm text-slate-400">Nothing {filter} right now.</p>
      ) : (
        <ul className="mt-5 grid gap-3">
          {orgs.map((org) => (
            <li key={org.id} className="rounded-2xl border border-white/10 bg-[#111E32] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-lg font-bold">{org.name}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    NZBN {org.nzbn ?? "—"} · MVTR {org.mvtr_number ?? "—"} · by {org.created_by_name ?? "unknown"}
                    {org.created_by_email ? ` (${org.created_by_email})` : ""} · {new Date(org.created_at).toLocaleDateString("en-NZ")}
                  </p>
                  {org.status_note && <p className="mt-1 text-xs text-slate-500">Note: {org.status_note}</p>}
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor={`note-${org.id}`}>Note to the dealership</label>
                <input id={`note-${org.id}`} maxLength={300} placeholder="Note (shown to the dealership)" value={notes[org.id] ?? ""}
                  onChange={(e) => setNotes((old) => ({ ...old, [org.id]: e.target.value }))}
                  className="min-h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#081426] px-3 text-sm" />
                {org.status !== "verified" && <button type="button" onClick={() => void review(org, "verified")} className="min-h-10 rounded-xl bg-emerald-600 px-4 text-xs font-bold hover:bg-emerald-500">Verify</button>}
                {org.status === "pending" && <button type="button" onClick={() => void review(org, "rejected")} className="min-h-10 rounded-xl border border-white/15 px-4 text-xs font-bold hover:bg-white/5">Decline</button>}
                {org.status === "verified" && <button type="button" onClick={() => void review(org, "suspended")} className="min-h-10 rounded-xl border border-red-400/40 px-4 text-xs font-bold text-red-200 hover:bg-red-400/10">Suspend</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
