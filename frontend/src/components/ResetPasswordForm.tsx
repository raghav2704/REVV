"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { authInputClass } from "@/components/AuthCard";

export default function ResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }
    if (password.length < 8 || !/[a-z]/i.test(password) || !/\d/.test(password)) {
      setError("Use at least 8 characters, including a letter and a number.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/v1/auth/password-reset/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 429) throw new Error("Too many attempts. Please wait a little and try again.");
      if (!response.ok)
        throw new Error(typeof data.detail === "string" ? data.detail : "That didn't work. Request a new link and try again.");
      setDone(typeof data.detail === "string" ? data.detail : "Your password has been changed.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!token)
    return (
      <p className="text-sm text-zinc-300">
        This link is incomplete. <Link href="/forgot-password" className="font-semibold text-blue-400">Request a new one</Link>.
      </p>
    );
  if (done)
    return (
      <div className="space-y-5">
        <div role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm leading-6 text-emerald-200">{done}</div>
        <Link href="/login" className="block w-full rounded-xl bg-blue-600 px-5 py-3.5 text-center text-sm font-bold text-white hover:bg-blue-500">
          Sign in
        </Link>
      </div>
    );
  return (
    <form onSubmit={submit} className="space-y-5">
      {[
        ["new-password", "New password", password, setPassword],
        ["confirm-password", "Confirm new password", confirm, setConfirm],
      ].map(([id, label, value, set]) => (
        <div key={id as string}>
          <label htmlFor={id as string} className="block text-sm font-medium text-zinc-200">{label as string}</label>
          <input
            id={id as string}
            type="password"
            required
            minLength={8}
            maxLength={128}
            autoComplete="new-password"
            value={value as string}
            onChange={(event) => (set as (v: string) => void)(event.target.value)}
            className={authInputClass}
          />
        </div>
      ))}
      <p className="text-xs text-zinc-500">At least 8 characters, with a letter and a number. You’ll be signed out on other devices.</p>
      {error && <div role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-300">{error}</div>}
      <button type="submit" disabled={busy} className="w-full rounded-xl bg-blue-600 px-5 py-3.5 text-sm font-bold text-white transition hover:bg-blue-500 disabled:opacity-50">
        {busy ? "Saving…" : "Change password"}
      </button>
    </form>
  );
}
