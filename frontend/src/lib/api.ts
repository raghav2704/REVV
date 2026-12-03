/* Small fetch helper shared by the seller and buyer AI panels. Same-origin
   cookies only; errors become readable messages. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: "include", cache: "no-store", ...init });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      response.status === 429
        ? "Too many requests. Wait a minute and try again."
        : response.status === 401
          ? "Sign in to use this."
          : typeof data?.detail === "string"
            ? data.detail
            : `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }
  return data as T;
}

export function postJson<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export const money = (value: number) =>
  new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", maximumFractionDigits: 0 }).format(value);

export const count = (value: number) => value.toLocaleString("en-NZ");
