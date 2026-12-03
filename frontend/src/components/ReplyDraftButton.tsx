"use client";

import { useState } from "react";
import { postJson } from "@/lib/api";

type DraftResult = {
  draft: string;
  provider: "claude" | "rules";
  notice: string | null;
  placeholders: string[];
  guidance: string;
};

/* Seller-only: fills the message box with a grounded draft reply. It never
   sends; unfilled [placeholders] are reported so the page can block sending. */
export default function ReplyDraftButton({
  conversationId,
  hasText,
  onDraft,
}: {
  conversationId: number;
  hasText: boolean;
  onDraft: (text: string, placeholders: string[]) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  async function draft() {
    if (hasText && !window.confirm("Replace what you've typed with a REVV AI draft?")) return;
    setBusy(true);
    setError("");
    try {
      const result = await postJson<DraftResult>(`/api/v1/seller/conversations/${conversationId}/reply-draft`);
      onDraft(result.draft, result.placeholders.map((item) => `[${item}]`));
      setNote(
        `${result.provider === "claude" ? "Drafted by Claude" : "Drafted from your listing details"}. ${result.guidance}${result.notice ? ` ${result.notice}` : ""}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't draft a reply.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
      <button
        type="button"
        onClick={() => void draft()}
        disabled={busy}
        className="min-h-9 rounded-lg border border-blue-400/30 bg-blue-500/10 px-3 text-xs font-semibold text-blue-100 hover:border-blue-300/60 disabled:opacity-60"
      >
        {busy ? "Drafting…" : "✦ Draft a reply with REVV AI"}
      </button>
      {note && (
        <p role="status" className="min-w-0 flex-1 text-[11px] leading-4 text-slate-400">
          {note}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-200">
          {error}
        </p>
      )}
    </div>
  );
}
