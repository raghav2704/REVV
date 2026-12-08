"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import SignInRequired from "@/components/SignInRequired";
import StatusBadge from "@/components/dealer/StatusBadge";
import { ApiError, money, postJson, request } from "@/lib/api";

type Org = {
  id: number; name: string; nzbn: string | null; mvtr_number: string | null; status: string; status_note: string | null;
  role: string; branch_id: number | null; permissions: string[]; branches: number; staff: number; active_listings: number;
};
type Branch = { id: number; name: string; location: string; phone: string | null; active_listings: number };
type Staff = { user_id: number; full_name: string; email?: string; role: string; role_label: string; branch_id: number | null; branch_name: string | null };
type Car = { id: number; year: number; make: string; model: string; price_nzd: number; mileage_km: number; listing_status: string; branch_name: string | null };
type AuditRow = { id: number; action: string; actor_name: string | null; created_at: string; details: Record<string, unknown> };

const ROLES: [string, string][] = [
  ["owner", "Owner"], ["admin", "Administrator"], ["branch_manager", "Branch manager"],
  ["sales_manager", "Sales manager"], ["salesperson", "Salesperson"], ["inventory_manager", "Inventory manager"],
];
const ACTIONS: Record<string, string> = {
  "org.created": "created the dealership", "org.updated": "updated business details", "org.verified": "verified the dealership",
  "org.rejected": "declined verification", "org.suspended": "suspended the dealership", "branch.created": "added a branch",
  "branch.updated": "updated a branch", "branch.deleted": "removed a branch", "staff.added": "added a team member",
  "staff.role_changed": "changed a team member's role", "staff.removed": "removed a team member", "inventory.assigned": "moved a listing",
};
const input = "min-h-11 w-full rounded-xl border border-white/10 bg-[#081426] px-3.5 text-sm text-white focus:border-blue-400 focus:outline-none";
const button = "min-h-11 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50";

type Tab = "overview" | "branches" | "team" | "inventory" | "activity";

export default function DealerWorkspace({ orgId }: { orgId: number }) {
  const [org, setOrg] = useState<Org | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "signed-out" | "missing" | "error">("loading");
  const [tab, setTab] = useState<Tab>("overview");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [cars, setCars] = useState<Car[]>([]);
  const [activity, setActivity] = useState<AuditRow[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const base = `/api/v1/dealers/organisations/${orgId}`;
  const can = (permission: string) => Boolean(org?.permissions.includes(permission));

  const load = useCallback(async () => {
    try {
      const detail = await request<Org>(base);
      setOrg(detail);
      setState("ready");
      const tasks: Promise<unknown>[] = [request<{ data: Branch[] }>(`${base}/branches`).then((r) => setBranches(r.data))];
      if (detail.permissions.includes("staff.view")) tasks.push(request<{ data: Staff[] }>(`${base}/staff`).then((r) => setStaff(r.data)));
      if (detail.permissions.includes("inventory.view")) tasks.push(request<{ data: Car[] }>(`${base}/inventory`).then((r) => setCars(r.data)));
      if (detail.permissions.includes("audit.view")) tasks.push(request<{ data: AuditRow[] }>(`${base}/audit`).then((r) => setActivity(r.data)));
      await Promise.all(tasks);
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) setState("signed-out");
      else if (failure instanceof ApiError && failure.status === 404) setState("missing");
      else setState("error");
    }
  }, [base]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(first);
  }, [load]);

  async function act(run: () => Promise<unknown>, done: string) {
    setError("");
    setNotice("");
    try {
      await run();
      setNotice(done);
      await load();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That didn't work.");
    }
  }

  if (state === "signed-out") return <Shell><SignInRequired what="this dealership" detail="Sign in with the account that belongs to this dealership." /></Shell>;
  if (state === "missing") return <Shell><p className="text-slate-300">This dealership doesn’t exist or you’re not part of it. <Link href="/dealer/dealerships" className="text-blue-300 underline">Your dealerships</Link></p></Shell>;
  if (state === "error") return <Shell><p role="alert" className="text-red-300">The dealership couldn’t be loaded. Refresh to try again.</p></Shell>;
  if (!org) return <Shell><p className="text-slate-400">Loading…</p></Shell>;

  const tabs: [Tab, string, boolean][] = [
    ["overview", "Overview", true], ["branches", "Branches", true], ["team", "Team", can("staff.view")],
    ["inventory", "Inventory", can("inventory.view")], ["activity", "Activity", can("audit.view")],
  ];

  return (
    <Shell>
      <Link href="/dealer/dealerships" className="text-sm text-blue-300">← Your dealerships</Link>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{org.name}</h1>
        <StatusBadge status={org.status} />
      </div>
      {org.status === "pending" && <p className="mt-3 text-sm text-amber-100">REVV is checking this dealership. You can set up branches and your team now; listings can join once it’s verified.</p>}
      {org.status_note && org.status !== "verified" && <p className="mt-2 text-sm text-slate-400">Note from REVV: {org.status_note}</p>}

      <nav aria-label="Dealership sections" className="mt-7 flex gap-1 overflow-x-auto border-b border-white/10">
        {tabs.filter(([, , show]) => show).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setTab(key)} aria-current={tab === key ? "page" : undefined}
            className={`min-h-11 whitespace-nowrap border-b-2 px-4 text-sm font-semibold ${tab === key ? "border-blue-400 text-white" : "border-transparent text-slate-400 hover:text-white"}`}>
            {label}
          </button>
        ))}
      </nav>

      {(notice || error) && (
        <p role={error ? "alert" : "status"} className={`mt-5 rounded-xl border p-3 text-sm ${error ? "border-red-400/30 bg-red-400/10 text-red-200" : "border-emerald-400/30 bg-emerald-400/10 text-emerald-100"}`}>
          {error || notice}
        </p>
      )}

      <div className="mt-6">
        {tab === "overview" && <Overview org={org} />}
        {tab === "branches" && <Branches branches={branches} canManage={can("branch.manage")} base={base} act={act} />}
        {tab === "team" && <Team staff={staff} branches={branches} canManage={can("staff.manage")} myRole={org.role} base={base} act={act} />}
        {tab === "inventory" && <Inventory cars={cars} />}
        {tab === "activity" && <Activity rows={activity} />}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main className="min-h-screen px-5 py-12 text-white sm:px-8"><div className="mx-auto max-w-5xl">{children}</div></main>;
}

function Overview({ org }: { org: Org }) {
  const tiles: [string, string | number][] = [["Active listings", org.active_listings], ["Branches", org.branches], ["Team members", org.staff]];
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        {tiles.map(([label, value]) => (
          <div key={label} className="revv-card rounded-2xl p-5">
            <p className="text-xs text-slate-400">{label}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <dl className="revv-card grid gap-2 rounded-2xl p-5 text-sm sm:grid-cols-[180px_1fr]">
        <dt className="text-slate-400">NZBN</dt><dd>{org.nzbn ?? "Not provided"}</dd>
        <dt className="text-slate-400">MVTR number</dt><dd>{org.mvtr_number ?? "Not provided"}</dd>
        <dt className="text-slate-400">Your role</dt><dd>{ROLES.find(([key]) => key === org.role)?.[1]}</dd>
      </dl>
      <p className="text-sm text-slate-400">
        Listing analytics and AI pricing for your stock live in <Link href="/seller-studio/performance" className="text-blue-300 underline">Seller Studio</Link>.
      </p>
    </div>
  );
}

type Act = (run: () => Promise<unknown>, done: string) => Promise<void>;

function Branches({ branches, canManage, base, act }: { branches: Branch[]; canManage: boolean; base: string; act: Act }) {
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  function add(event: FormEvent) {
    event.preventDefault();
    void act(() => postJson(`${base}/branches`, { name: name.trim(), location: location.trim() }), "Branch added.").then(() => {
      setName("");
      setLocation("");
    });
  }
  return (
    <div className="space-y-5">
      {branches.length === 0 ? <p className="text-sm text-slate-400">No branches yet.</p> : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {branches.map((b) => (
            <li key={b.id} className="revv-card flex items-start justify-between gap-3 rounded-2xl p-5">
              <div>
                <p className="font-semibold">{b.name}</p>
                <p className="mt-1 text-xs text-slate-400">{b.location} · {b.active_listings} active listing{b.active_listings === 1 ? "" : "s"}</p>
              </div>
              {canManage && (
                <button type="button" className="text-xs font-semibold text-slate-400 hover:text-red-200"
                  onClick={() => window.confirm(`Remove the ${b.name} branch?`) && void act(() => request(`${base}/branches/${b.id}`, { method: "DELETE" }), "Branch removed.")}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <form onSubmit={add} className="revv-card grid gap-3 rounded-2xl p-5 sm:grid-cols-[1fr_1fr_auto]">
          <label className="sr-only" htmlFor="branch-name">Branch name</label>
          <input id="branch-name" required minLength={2} maxLength={120} placeholder="Branch name" value={name} onChange={(e) => setName(e.target.value)} className={input} />
          <label className="sr-only" htmlFor="branch-location">Town or city</label>
          <input id="branch-location" required minLength={2} maxLength={100} placeholder="Town or city" value={location} onChange={(e) => setLocation(e.target.value)} className={input} />
          <button type="submit" className={button}>Add branch</button>
        </form>
      )}
    </div>
  );
}

function Team({ staff, branches, canManage, myRole, base, act }: {
  staff: Staff[]; branches: Branch[]; canManage: boolean; myRole: string; base: string; act: Act;
}) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("salesperson");
  const [branch, setBranch] = useState("");
  const grantable = ROLES.filter(([key]) => myRole === "owner" || !["owner", "admin"].includes(key));
  function add(event: FormEvent) {
    event.preventDefault();
    void act(() => postJson(`${base}/staff`, { email: email.trim(), role, branch_id: branch ? Number(branch) : null }), "Team member added.")
      .then(() => setEmail(""));
  }
  return (
    <div className="space-y-5">
      <div className="revv-card overflow-x-auto rounded-2xl">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="text-xs text-slate-400"><tr><th className="p-4 font-medium">Name</th><th className="p-4 font-medium">Role</th><th className="p-4 font-medium">Branch</th><th className="p-4" /></tr></thead>
          <tbody>
            {staff.map((s) => (
              <tr key={s.user_id} className="border-t border-white/5">
                <td className="p-4"><p className="font-semibold">{s.full_name}</p>{s.email && <p className="text-xs text-slate-500">{s.email}</p>}</td>
                <td className="p-4">{s.role_label}</td>
                <td className="p-4 text-slate-300">{s.branch_name ?? "All branches"}</td>
                <td className="p-4 text-right">
                  {canManage && (myRole === "owner" || !["owner", "admin"].includes(s.role)) && (
                    <button type="button" className="text-xs font-semibold text-slate-400 hover:text-red-200"
                      onClick={() => window.confirm(`Remove ${s.full_name} from the team?`) && void act(() => request(`${base}/staff/${s.user_id}`, { method: "DELETE" }), "Team member removed.")}>
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canManage && (
        <form onSubmit={add} className="revv-card grid gap-3 rounded-2xl p-5 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto]">
          <label className="sr-only" htmlFor="staff-email">Their REVV account email</label>
          <input id="staff-email" type="email" required placeholder="Their REVV account email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
          <label className="sr-only" htmlFor="staff-role">Role</label>
          <select id="staff-role" value={role} onChange={(e) => setRole(e.target.value)} className={input}>
            {grantable.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
          <label className="sr-only" htmlFor="staff-branch">Branch</label>
          <select id="staff-branch" value={branch} onChange={(e) => setBranch(e.target.value)} disabled={["owner", "admin"].includes(role)} className={input}>
            <option value="">All branches</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button type="submit" className={button}>Add</button>
        </form>
      )}
    </div>
  );
}

function Inventory({ cars }: { cars: Car[] }) {
  if (cars.length === 0)
    return <p className="text-sm text-slate-400">No listings in this dealership yet. Create a listing in <Link href="/sell" className="text-blue-300 underline">Sell</Link>, then move it here from My listings.</p>;
  return (
    <div className="revv-card overflow-x-auto rounded-2xl">
      <table className="w-full min-w-[600px] text-left text-sm">
        <thead className="text-xs text-slate-400"><tr><th className="p-4 font-medium">Vehicle</th><th className="p-4 font-medium">Price</th><th className="p-4 font-medium">Kilometres</th><th className="p-4 font-medium">Branch</th><th className="p-4 font-medium">Status</th></tr></thead>
        <tbody>
          {cars.map((car) => (
            <tr key={car.id} className="border-t border-white/5">
              <td className="p-4"><Link href={`/cars/${car.id}`} className="font-semibold hover:text-blue-200">{car.year} {car.make} {car.model}</Link></td>
              <td className="p-4 tabular-nums">{money(car.price_nzd)}</td>
              <td className="p-4 tabular-nums">{car.mileage_km.toLocaleString("en-NZ")} km</td>
              <td className="p-4 text-slate-300">{car.branch_name ?? "—"}</td>
              <td className="p-4 capitalize text-slate-300">{car.listing_status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Activity({ rows }: { rows: AuditRow[] }) {
  if (rows.length === 0) return <p className="text-sm text-slate-400">No activity yet.</p>;
  return (
    <ol className="revv-card divide-y divide-white/5 rounded-2xl">
      {rows.map((row) => (
        <li key={row.id} className="flex flex-wrap justify-between gap-2 p-4 text-sm">
          <span><strong className="text-white">{row.actor_name ?? "Someone"}</strong> <span className="text-slate-300">{ACTIONS[row.action] ?? row.action}</span></span>
          <time className="text-xs text-slate-500" dateTime={row.created_at}>{new Date(row.created_at).toLocaleString("en-NZ", { dateStyle: "medium", timeStyle: "short" })}</time>
        </li>
      ))}
    </ol>
  );
}
