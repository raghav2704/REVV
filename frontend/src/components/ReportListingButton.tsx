"use client";

import Link from "next/link";
import { useId, useState, type FormEvent } from "react";

const REASONS = [
  ["misleading", "Details or photos are misleading"],
  ["wrong_price", "Price looks wrong"],
  ["already_sold", "Already sold"],
  ["scam", "Looks like a scam"],
  ["offensive", "Offensive content"],
  ["other", "Something else"],
] as const;

export default function ReportListingButton({ vehicleId }: { vehicleId: number }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>("misleading");
  const [details, setDetails] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "login" | "error">("idle");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("sending");
    try {
      const response = await fetch(`/api/v1/cars/${vehicleId}/report`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason, details }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) return setState("login");
      if (!response.ok) {
        setMessage(typeof data.detail === "string" ? data.detail : "We couldn’t send that report. Please try again.");
        return setState("error");
      }
      setMessage(data.message ?? "Thanks. Our team will review this listing.");
      setState("done");
    } catch {
      setMessage("We couldn’t send that report. Please try again.");
      setState("error");
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="mt-4 w-full text-center text-xs font-medium text-slate-400 underline-offset-4 transition hover:text-amber-200 hover:underline">
        ⚑ Report this listing
      </button>
    );
  }
  return (
    <div className="mt-4 rounded-2xl border border-amber-300/20 bg-amber-400/[0.04] p-4">
      {state === "done" ? (
        <p role="status" className="text-sm text-emerald-300">{message}</p>
      ) : state === "login" ? (
        <p role="status" className="text-sm text-slate-300">
          Please <Link href="/login" className="font-semibold text-blue-300 underline">log in</Link> to report a listing, so we can follow up if needed.
        </p>
      ) : (
        <form onSubmit={(event) => void submit(event)} className="space-y-3">
          <p className="text-sm font-semibold text-white">Report this listing</p>
          <label htmlFor={`${id}-reason`} className="block text-xs text-slate-400">
            What’s wrong?
            <select id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#0b1423] px-3 py-2.5 text-sm text-white">
              {REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label htmlFor={`${id}-details`} className="block text-xs text-slate-400">
            Details (optional)
            <textarea id={`${id}-details`} maxLength={1000} rows={3} value={details} onChange={(e) => setDetails(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-[#0b1423] px-3 py-2.5 text-sm text-white" />
          </label>
          {state === "error" && <p role="alert" className="text-xs text-red-300">{message}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={state === "sending"}
              className="min-h-10 flex-1 rounded-lg bg-amber-400 px-4 text-sm font-semibold text-amber-950 disabled:opacity-60">
              {state === "sending" ? "Sending…" : "Send report"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="min-h-10 rounded-lg border border-white/15 px-4 text-sm text-slate-300">
              Cancel
            </button>
          </div>
          <p className="text-[11px] leading-4 text-slate-400">Reports go to REVV’s team, not the seller. Your identity isn’t shown in the review queue.</p>
        </form>
      )}
    </div>
  );
}
