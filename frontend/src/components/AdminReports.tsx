"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Report = {
  id: number;
  vehicle_id: number;
  reason: string;
  details: string;
  created_at: string;
  year: number;
  make: string;
  model: string;
  listing_status: string;
};

const REASON_LABELS: Record<string, string> = {
  misleading: "Misleading details or photos",
  wrong_price: "Price looks wrong",
  already_sold: "Already sold",
  scam: "Possible scam",
  offensive: "Offensive content",
  other: "Other",
};

export default function AdminReports() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/admin/reports", { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      setReports(data.reports as Report[]);
      setError("");
    } catch {
      setError("Reports couldn’t be loaded.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: loads the queue on mount
    void load();
  }, [load]);

  async function review(id: number, status: "reviewed" | "dismissed") {
    setBusy(id);
    try {
      const response = await fetch(`/api/v1/admin/reports/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error();
      setReports((old) => old?.filter((item) => item.id !== id) ?? null);
    } catch {
      setError("That report couldn’t be updated. Refresh and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="mt-12" aria-labelledby="reports-heading">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 id="reports-heading" className="text-2xl font-bold">Reported listings</h2>
          <p className="mt-2 text-sm text-slate-400">Open reports from signed-in users. Reporter identities are not shown.</p>
        </div>
        {reports && (
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${reports.length ? "bg-amber-400/15 text-amber-200" : "bg-emerald-400/10 text-emerald-300"}`}>
            {reports.length ? `${reports.length} open` : "All clear"}
          </span>
        )}
      </div>
      {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
      {reports === null && !error && <div className="revv-skeleton mt-6 h-24 rounded-2xl" />}
      {reports && reports.length > 0 && (
        <ul className="mt-6 space-y-3">
          {reports.map((item) => (
            <li key={item.id} className="revv-card flex flex-wrap items-start justify-between gap-4 rounded-2xl p-5">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-amber-200">{REASON_LABELS[item.reason] ?? item.reason}</p>
                <Link href={`/cars/${item.vehicle_id}`} className="mt-1 block font-semibold text-white hover:text-blue-200">
                  {item.year} {item.make} {item.model}
                </Link>
                {item.details && <p className="mt-2 max-w-2xl whitespace-pre-wrap break-words text-sm text-slate-300">{item.details}</p>}
                <p className="mt-2 text-[11px] text-slate-500">
                  Reported {new Date(item.created_at).toLocaleString("en-NZ")} · listing {item.listing_status}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" disabled={busy === item.id} onClick={() => void review(item.id, "reviewed")}
                  className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">Mark reviewed</button>
                <button type="button" disabled={busy === item.id} onClick={() => void review(item.id, "dismissed")}
                  className="rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold text-slate-200 disabled:opacity-50">Dismiss</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
