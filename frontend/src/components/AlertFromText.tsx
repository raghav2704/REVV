"use client";

import { useState } from "react";
import { postJson } from "@/lib/api";

type Preview = {
  query: string;
  chips: string[];
  suggested_name: string;
  matching_now: number;
  provider: "claude" | "rules";
  notes: string[];
};

const EXAMPLES = ["Hybrid SUV under $35k, 2018 or newer, under 80,000 km", "Toyota or Mazda hatchback under $20k in Auckland"];

/* Describe the car you want in plain English, check what REVV understood, then
   save it as an alert. Nothing is saved until the buyer confirms. */
export default function AlertFromText({ onSaved }: { onSaved: () => void }) {
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"read" | "save" | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  async function read(event?: React.FormEvent) {
    event?.preventDefault();
    if (text.trim().length < 3) return;
    setBusy("read");
    setError("");
    setSaved("");
    try {
      const result = await postJson<Preview>("/api/v1/saved-searches/interpret", { text: text.trim() });
      setPreview(result);
      setName(result.suggested_name);
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : "Couldn't read that.");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!preview) return;
    setBusy("save");
    setError("");
    try {
      await postJson("/api/v1/saved-searches", { name: name.trim() || preview.suggested_name, query: preview.query });
      setSaved(`Saved “${name.trim() || preview.suggested_name}”. New matching listings will show here.`);
      setPreview(null);
      setText("");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the alert.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="revv-card mt-10 rounded-2xl p-5 sm:p-6" aria-labelledby="alert-heading">
      <p className="revv-eyebrow">REVV AI</p>
      <h2 id="alert-heading" className="mt-2 text-lg font-semibold">
        Describe the car, get an alert
      </h2>
      <form onSubmit={(event) => void read(event)} className="mt-4">
        <label htmlFor="alert-text" className="sr-only">
          Describe the car you want
        </label>
        <textarea
          id="alert-text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={500}
          rows={2}
          placeholder={`e.g. “${EXAMPLES[0]}”`}
          className="w-full rounded-xl border border-white/10 bg-[#0a1220] p-3 text-sm text-white placeholder:text-slate-500 focus:border-blue-400/60 focus:outline-none"
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setText(example)}
                className="min-h-8 rounded-full border border-white/10 px-3 text-[11px] text-slate-300 hover:text-white"
              >
                {example}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={busy !== null || text.trim().length < 3}
            className="revv-btn-primary min-h-10 rounded-lg px-4 text-sm font-semibold disabled:opacity-50"
          >
            {busy === "read" ? "Reading…" : "Check what REVV understood"}
          </button>
        </div>
      </form>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-200">
          {error}
        </p>
      )}
      {saved && (
        <p role="status" className="mt-3 text-sm text-emerald-200">
          {saved}
        </p>
      )}

      {preview && (
        <div className="mt-4 rounded-xl border border-blue-400/20 bg-blue-500/[0.05] p-4" aria-live="polite">
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-200">
            REVV will alert you about {preview.provider === "claude" ? "(read by Claude)" : "(read by REVV rules)"}
          </p>
          <p className="mt-2 flex flex-wrap gap-1.5">
            {preview.chips.map((chip) => (
              <span key={chip} className="rounded-full border border-white/15 px-2.5 py-1 text-xs text-slate-100">
                {chip}
              </span>
            ))}
            <span className="rounded-full border border-white/15 px-2.5 py-1 text-xs text-slate-100">Real listings only</span>
          </p>
          <p className="mt-3 text-sm text-slate-300 tabular">
            {preview.matching_now} listing{preview.matching_now === 1 ? "" : "s"} match today.
          </p>
          {preview.notes.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-slate-400">
              {preview.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 text-xs text-slate-400">
              Alert name
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={80}
                className="mt-1 block min-h-10 w-full rounded-lg border border-white/10 bg-[#0a1220] px-3 text-sm text-white focus:border-blue-400/60 focus:outline-none"
              />
            </label>
            <button
              type="button"
              onClick={() => void save()}
              disabled={busy !== null}
              className="revv-btn-primary min-h-10 rounded-lg px-4 text-sm font-semibold disabled:opacity-50"
            >
              {busy === "save" ? "Saving…" : "Save alert"}
            </button>
            <button type="button" onClick={() => setPreview(null)} className="min-h-10 rounded-lg px-3 text-sm text-slate-400 hover:text-white">
              Edit text
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
