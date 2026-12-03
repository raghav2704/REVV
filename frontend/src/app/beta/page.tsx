import type { Metadata } from "next";
import { safeNext } from "@/lib/server-config";

export const metadata: Metadata = {
  title: "Private beta | REVV",
  robots: { index: false, follow: false },
};

export default async function BetaPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : "/");
  const failed = params.error === "1";
  return (
    <main className="flex min-h-[80vh] items-center justify-center px-5 py-16 text-white">
      <div className="revv-card w-full max-w-md rounded-3xl p-8 sm:p-10">
        <p className="text-[10px] font-bold uppercase tracking-[.22em] text-cyan-300">Private beta</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">REVV is invite-only for now.</h1>
        <p className="mt-3 text-sm leading-6 text-slate-400">
          Enter the access code you were given. You’ll stay signed in to the beta on this device for 30 days.
        </p>
        <form action="/beta/unlock" method="post" className="mt-7 space-y-3">
          <input type="hidden" name="next" value={next} />
          <label htmlFor="beta-code" className="text-xs font-semibold text-slate-300">Access code</label>
          <input
            id="beta-code"
            name="code"
            type="password"
            required
            autoComplete="off"
            maxLength={200}
            aria-invalid={failed || undefined}
            aria-describedby={failed ? "beta-error" : undefined}
            className="min-h-12 w-full rounded-xl border border-white/10 bg-[#081426] px-4 text-sm text-white focus:border-blue-400 focus:outline-none"
          />
          {failed && (
            <p id="beta-error" role="alert" className="text-xs text-amber-200">
              That code didn’t work. Check it and try again.
            </p>
          )}
          <button type="submit" className="min-h-12 w-full rounded-xl bg-blue-600 text-sm font-semibold text-white hover:bg-blue-500">
            Enter REVV
          </button>
        </form>
      </div>
    </main>
  );
}
