/*
 * Server-side settings shared by the proxy, route handlers and server components.
 * Never import this from a client component.
 */

/** Where the FastAPI backend lives (Render's private network address in production). */
const rawApiOrigin = process.env.REVV_API_ORIGIN || "http://127.0.0.1:8000";
// Render's "hostport" value has no scheme (e.g. revv-api-ab12:10000); the private network is plain HTTP.
export const API_ORIGIN = rawApiOrigin.includes("://") ? rawApiOrigin : `http://${rawApiOrigin}`;

/** Private-beta access code. Unset = no gate (local development, or a public launch). */
export const BETA_CODE = process.env.REVV_BETA_CODE || "";

/** Shared with the backend so it can trust the forwarded visitor address. */
export const PROXY_SECRET = process.env.REVV_PROXY_SECRET || "";

export const BETA_COOKIE = "revv_beta";

/** Hash stored in the beta cookie: never the code itself. */
export async function betaToken(code: string): Promise<string> {
  const data = new TextEncoder().encode(`revv-beta-v1:${code}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Constant-time comparison for equal-length hex strings. */
export function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return difference === 0;
}

/** Only same-site relative paths, so the gate can never redirect off REVV. */
export function safeNext(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  return value.slice(0, 500);
}

/**
 * The address visitors use, for absolute redirects from route handlers (whose
 * request.url can report the internal host). REVV_PUBLIC_URL wins when set.
 */
export function siteOrigin(request: { headers: Headers; nextUrl: URL }): string {
  const configured = process.env.REVV_PUBLIC_URL?.replace(/\/$/, "");
  if (configured) return configured;
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") || request.nextUrl.protocol.replace(":", "");
  return host ? `${proto}://${host}` : request.nextUrl.origin;
}
