import Link from "next/link";
import type { ReactNode } from "react";
import RevvCarMark from "@/components/RevvCarMark";

/* Shared shell for the small account pages (forgot / reset password). */
export const authInputClass =
  "mt-2 w-full rounded-xl border border-white/10 bg-[#111c2d] px-4 py-3 text-white outline-none transition focus:border-blue-500 focus:ring-1 focus:ring-blue-500";

export default function AuthCard({ eyebrow, title, intro, children }: {
  eyebrow: string;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080e18] px-6 py-16 text-white">
      <div className="w-full max-w-md">
        <Link href="/login" className="text-sm font-medium text-blue-400 transition hover:text-blue-300">
          ← Back to sign in
        </Link>
        <div className="mt-6 rounded-3xl border border-white/10 bg-[#0b1420] p-8 shadow-2xl">
          <RevvCarMark size={76} motion="intro" className="-ml-1 mb-4" />
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-blue-400">{eyebrow}</p>
          <h1 className="mt-3 text-3xl font-black tracking-tight">{title}</h1>
          <p className="mt-2 text-sm leading-6 text-zinc-400">{intro}</p>
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </main>
  );
}
