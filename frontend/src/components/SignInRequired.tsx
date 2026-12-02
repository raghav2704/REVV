import Link from "next/link";

/* One consistent signed-out state for every account page. */
export default function SignInRequired({ what, detail }: { what: string; detail: string }) {
  return (
    <div className="revv-card mx-auto max-w-xl rounded-3xl p-8 text-center sm:p-10">
      <div
        aria-hidden="true"
        className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-blue-400/30 bg-blue-500/10 text-blue-300"
      >
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6">
          <rect x="5" y="10" width="14" height="10" rx="2" />
          <path d="M8 10V7a4 4 0 118 0v3" />
        </svg>
      </div>
      <h2 className="mt-5 text-xl font-semibold text-white">Sign in to see {what}</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-400">{detail}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href="/login" className="min-h-11 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-500">
          Sign in
        </Link>
        <Link href="/register" className="revv-glass min-h-11 rounded-xl px-5 py-3 text-sm font-semibold text-slate-100 hover:border-blue-400/50">
          Create an account
        </Link>
      </div>
    </div>
  );
}
