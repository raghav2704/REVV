"use client";

import Link from "next/link";
import PhotoValuation from "@/components/PhotoValuation";
import SignInRequired from "@/components/SignInRequired";
import { useSignedIn } from "@/components/useSignedIn";

export default function ValuationPage() {
  const signedIn = useSignedIn();
  return (
    <main className="min-h-screen px-5 py-14 text-white sm:px-8">
      <div className="mx-auto max-w-6xl">
        <p className="revv-eyebrow">AI valuation</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.04em] sm:text-5xl"><span className="revv-gradient-text">What&apos;s my car worth?</span></h1>
        <p className="mt-4 max-w-2xl text-sm leading-7 text-slate-400">
          Snap a few photos. AI recognises the car and checks its visible condition, then REVV prices it against similar cars
          for sale right now. Free for members: 5 estimates a day.{" "}
          <Link href="/dealer" className="text-blue-300 hover:text-blue-200">Dealers get trade-in appraisals →</Link>
        </p>
        <div className="mt-10">
          {signedIn === "loading" && <div className="revv-skeleton h-96 rounded-3xl" role="status"><span className="sr-only">Loading</span></div>}
          {signedIn === "out" && <SignInRequired what="your car's value" detail="Create a free account to get AI-assisted estimates from your photos." />}
          {signedIn === "in" && <PhotoValuation />}
        </div>
      </div>
    </main>
  );
}
