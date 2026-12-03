import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { BETA_CODE, BETA_COOKIE, betaToken, safeNext, sameToken, siteOrigin } from "@/lib/server-config";

/* Checks the private-beta access code and sets the access cookie. */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const next = safeNext(String(form.get("next") ?? "/"));
  const origin = siteOrigin(request);
  if (!BETA_CODE) return NextResponse.redirect(new URL(next, origin), 303);

  const code = String(form.get("code") ?? "").slice(0, 200);
  const expected = await betaToken(BETA_CODE);
  const given = await betaToken(code);
  if (!sameToken(given, expected)) {
    // A short delay slows guessing; the code itself should be long and random.
    await new Promise((resolve) => setTimeout(resolve, 600));
    const retry = new URL("/beta", origin);
    retry.searchParams.set("error", "1");
    retry.searchParams.set("next", next);
    return NextResponse.redirect(retry, 303);
  }
  const response = NextResponse.redirect(new URL(next, origin), 303);
  response.cookies.set({
    name: BETA_COOKIE,
    value: expected,
    httpOnly: true,
    secure: process.env.REVV_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}
