"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import SignInRequired from "@/components/SignInRequired";

type Me = { id: number; full_name: string; email: string; role: string };

export default function AccountPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "error">("loading");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleted, setDeleted] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/v1/auth/me", { credentials: "include", cache: "no-store", signal: abort.signal })
      .then(async (response) => {
        if (response.status === 401) return setState("signed-out");
        if (!response.ok) return setState("error");
        setMe(await response.json());
        setState("ready");
      })
      .catch((failure) => {
        if (!(failure instanceof DOMException && failure.name === "AbortError")) setState("error");
      });
    return () => abort.abort();
  }, []);

  async function deleteAccount(event: FormEvent) {
    event.preventDefault();
    if (confirm !== "DELETE") return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/account/delete", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, confirm }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 429) throw new Error("Too many attempts. Please wait a little and try again.");
      if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Your account couldn’t be deleted. Try again.");
      setDeleted(true);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen px-5 py-12 text-white sm:px-8">
      <div className="mx-auto max-w-2xl">
        <p className="text-[10px] font-bold uppercase tracking-[.22em] text-blue-400">REVV / Account</p>
        <h1 className="mt-2 text-4xl font-semibold tracking-tight">Your account</h1>

        {state === "loading" && <p className="mt-8 text-slate-400">Loading…</p>}
        {state === "error" && (
          <p role="alert" className="mt-8 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
            Your account couldn’t be loaded. Refresh to try again.
          </p>
        )}
        {state === "signed-out" && !deleted && (
          <div className="mt-8">
            <SignInRequired what="your account" detail="Manage your details, password and privacy." />
          </div>
        )}
        {deleted && (
          <div role="status" className="revv-card mt-8 rounded-2xl p-6">
            <h2 className="text-lg font-semibold">Your account has been deleted.</h2>
            <p className="mt-2 text-sm text-slate-400">Thanks for trying REVV. You’ve been signed out.</p>
            <Link href="/" className="mt-5 inline-block rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold">Back to REVV</Link>
          </div>
        )}

        {state === "ready" && me && !deleted && (
          <>
            <section className="revv-card mt-8 rounded-2xl p-6">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-400">Details</h2>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-[140px_1fr]">
                <dt className="text-slate-400">Name</dt>
                <dd>{me.full_name}</dd>
                <dt className="text-slate-400">Email</dt>
                <dd className="break-all">{me.email}</dd>
              </dl>
              <div className="mt-6 flex flex-wrap gap-3 text-sm">
                <Link href="/forgot-password" className="revv-glass rounded-xl px-4 py-2.5 font-semibold hover:border-blue-400/50">Change password</Link>
                <Link href="/privacy" className="revv-glass rounded-xl px-4 py-2.5 font-semibold hover:border-blue-400/50">Privacy policy</Link>
              </div>
            </section>

            <section className="mt-8 rounded-2xl border border-red-500/25 bg-red-500/[0.04] p-6" aria-labelledby="delete-heading">
              <h2 id="delete-heading" className="text-lg font-semibold text-red-200">Delete account</h2>
              <p className="mt-2 text-sm leading-6 text-slate-300">
                This can’t be undone. Your name, email and password are removed; your watchlist, saved searches and AI
                chats are deleted; your listings are withdrawn and their photos deleted. Messages and offers stay with
                the other person but show you as “Deleted user”.
              </p>
              {me.role === "admin" ? (
                <p className="mt-4 text-sm text-amber-200">Admin accounts can’t be deleted here.</p>
              ) : (
                <form onSubmit={deleteAccount} className="mt-5 space-y-4">
                  <div>
                    <label htmlFor="delete-password" className="text-xs font-semibold text-slate-300">Your password</label>
                    <input id="delete-password" type="password" required autoComplete="current-password" value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-[#081426] px-4 text-sm focus:border-red-400 focus:outline-none" />
                  </div>
                  <div>
                    <label htmlFor="delete-confirm" className="text-xs font-semibold text-slate-300">Type DELETE to confirm</label>
                    <input id="delete-confirm" required autoComplete="off" value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-[#081426] px-4 text-sm focus:border-red-400 focus:outline-none" />
                  </div>
                  {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
                  <button type="submit" disabled={busy || confirm !== "DELETE" || !password}
                    className="min-h-11 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-40">
                    {busy ? "Deleting…" : "Delete my account"}
                  </button>
                </form>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
