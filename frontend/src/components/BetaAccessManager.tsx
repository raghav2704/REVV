"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type BetaUser = {
  user_id: number;
  full_name: string;
  email: string;
  plan: string;
  status: string;
  granted_at: string;
  note: string;
};

export default function BetaAccessManager() {
  const [users, setUsers] = useState<BetaUser[]>([]);
  const [openBeta, setOpenBeta] = useState(false);
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      fetch("/api/v1/dealer/admin/beta-access", { credentials: "include", cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!data) return;
          setUsers(data.users);
          setOpenBeta(data.open_beta);
        })
        .catch(() => undefined),
    []
  );

  useEffect(() => {
    load();
  }, [load]);

  async function update(targetEmail: string, enabled: boolean, targetNote = "") {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/v1/dealer/admin/beta-access", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail, enabled, note: targetNote }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setMessage(typeof data?.detail === "string" ? data.detail : `Request failed (${response.status})`);
        return;
      }
      setMessage(enabled ? `Beta access granted to ${targetEmail}.` : `Beta access removed for ${targetEmail}.`);
      setEmail("");
      setNote("");
      await load();
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (email.trim()) update(email.trim(), true, note.trim());
  }

  return (
    <div className="mt-10 rounded-2xl border bg-white p-6 shadow-sm">
      <h2 className="text-2xl font-bold">Premium AI beta access</h2>
      <p className="mt-1 text-sm text-slate-600">
        Invited dealers get AI listing analysis free during the beta. They must register first.
        {openBeta && " Open beta is ON: every signed-in seller currently has access."}
      </p>

      <form onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          <span className="font-semibold">Dealer email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="min-h-10 rounded-lg border px-3"
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-semibold">Note (optional)</span>
          <input
            maxLength={200}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="min-h-10 rounded-lg border px-3"
          />
        </label>
        <button disabled={busy} className="min-h-10 rounded-lg bg-slate-900 px-4 font-semibold text-white disabled:opacity-50">
          Grant beta access
        </button>
      </form>
      {message && <p className="mt-3 text-sm text-slate-700">{message}</p>}

      <table className="mt-5 w-full text-left text-sm">
        <thead className="text-slate-500">
          <tr><th className="py-2">Dealer</th><th>Plan</th><th>Status</th><th>Note</th><th /></tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.user_id} className="border-t">
              <td className="py-2">{user.full_name}<br /><span className="text-slate-500">{user.email}</span></td>
              <td>{user.plan}</td>
              <td>{user.status}</td>
              <td className="text-slate-600">{user.note}</td>
              <td className="text-right">
                {user.plan === "beta" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => update(user.email, user.status !== "active")}
                    className="text-sm font-semibold text-blue-700 underline disabled:opacity-50"
                  >
                    {user.status === "active" ? "Remove" : "Restore"}
                  </button>
                )}
              </td>
            </tr>
          ))}
          {users.length === 0 && (
            <tr><td colSpan={5} className="py-3 text-slate-500">No beta dealers yet.</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
