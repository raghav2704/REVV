import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { BETA_CODE, BETA_COOKIE, PROXY_SECRET, betaToken, sameToken } from "@/lib/server-config";

/*
 * Runs before every page and API request (Next.js 16 "proxy", Node.js runtime).
 *
 * 1. Private beta: when REVV_BETA_CODE is set, only visitors holding the access
 *    cookie get through. Pages redirect to /beta; API and photo requests get 401.
 * 2. Visitor address: /api and /uploads are rewritten to the backend, which sees
 *    only this server's address. The visitor's address is forwarded in
 *    x-revv-client-ip with the shared secret so per-visitor rate limits work.
 *    Any x-revv-* headers sent by the browser are removed first.
 */

const OPEN_PATHS = new Set(["/beta", "/beta/unlock", "/robots.txt", "/favicon.ico"]);

function visitorAddress(request: NextRequest): string | null {
  const direct = request.headers.get("cf-connecting-ip") || request.headers.get("true-client-ip");
  if (direct) return direct.trim();
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded ? forwarded.split(",")[0].trim() : null;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const backendBound = pathname.startsWith("/api/") || pathname.startsWith("/uploads/");

  if (BETA_CODE && !OPEN_PATHS.has(pathname)) {
    const cookie = request.cookies.get(BETA_COOKIE)?.value ?? "";
    if (!sameToken(cookie, await betaToken(BETA_CODE))) {
      if (backendBound) {
        return NextResponse.json({ detail: "REVV is in private beta. Enter the access code at /beta." }, { status: 401 });
      }
      const gate = new URL("/beta", request.url);
      gate.searchParams.set("next", `${pathname}${search}`);
      return NextResponse.redirect(gate);
    }
  }

  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()]) if (name.startsWith("x-revv-")) headers.delete(name);
  if (backendBound && PROXY_SECRET) {
    const address = visitorAddress(request);
    if (address) {
      headers.set("x-revv-client-ip", address);
      headers.set("x-revv-proxy-key", PROXY_SECRET);
    }
  }
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Everything except build assets; the beta gate must also cover /api and /uploads.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
