"use client";

import CarPlaceholder from "./CarPlaceholder";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

/*
 * REVV AI car advisor. A chat grounded in live REVV listings: the backend runs
 * Claude with REVV's own search tools (or the free rule-based matcher when AI is
 * off, over its daily cap, or unavailable). The conversation lives server-side;
 * only its id is kept in this tab's sessionStorage.
 */

type Card = {
  id: number;
  title: string;
  price_nzd: number;
  mileage_km: number;
  location: string;
  fuel_type: string | null;
  body_type: string | null;
  is_demo: boolean;
  photo_url: string | null;
  listing_url: string;
};
type Filters = Record<string, unknown> | null;
type Message = {
  role: "user" | "advisor";
  text: string;
  listings?: Card[];
  filters?: Filters;
  provider?: "claude" | "rules";
  notice?: string | null;
  suggestions?: string[];
};

const STARTERS = [
  "Family of five, mostly motorway driving, around $35k, nothing European",
  "First car for a new driver in Auckland, under $15k, cheap to run",
  "Something fun for weekends under $60k, automatic",
  "Reliable hybrid for city commuting, low kilometres, up to $30k",
];
const STORAGE_KEY = "revv-advisor-conversation";
const QUERY_KEYS: Record<string, string> = {
  max_budget: "max", min_budget: "min", body_type: "body", fuel_type: "fuel",
  transmission: "trans", drivetrain: "drive", location: "loc", min_year: "year",
  max_mileage: "km", min_seats: "seats",
};

const PRIORITY_NAMES: Record<string, string> = {
  sporty: "Sporty", reliability: "Reliability", efficiency: "Efficient", family: "Family",
  luxury: "Luxury", running_costs: "Cheap to run",
};

/** What the advisor is currently working from, as short chips. */
function profile(filters: Filters): string[] {
  if (!filters) return [];
  const chips: string[] = [];
  if (typeof filters.max_budget === "number") chips.push(`Up to ${money(filters.max_budget)}`);
  for (const key of ["body_type", "fuel_type", "transmission", "drivetrain", "location"])
    if (typeof filters[key] === "string" && filters[key]) chips.push(String(filters[key]));
  if (typeof filters.min_seats === "number") chips.push(`${filters.min_seats}+ seats`);
  if (typeof filters.min_year === "number") chips.push(`${filters.min_year} or newer`);
  if (typeof filters.max_mileage === "number") chips.push(`Under ${filters.max_mileage.toLocaleString("en-NZ")} km`);
  for (const make of (filters.makes as string[] | undefined) ?? []) chips.push(make);
  for (const make of (filters.exclude_makes as string[] | undefined) ?? []) chips.push(`No ${make}`);
  for (const fuel of (filters.exclude_fuels as string[] | undefined) ?? []) chips.push(`No ${fuel.toLowerCase()}`);
  for (const key of Object.keys((filters.priorities as Record<string, number> | undefined) ?? {}))
    if (PRIORITY_NAMES[key]) chips.push(PRIORITY_NAMES[key]);
  return chips;
}

const money = (value: number) =>
  new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", maximumFractionDigits: 0 }).format(value);

/** The advisor's last search as a shareable Smart Car Finder link. */
function finderLink(filters: Filters) {
  if (!filters) return null;
  const query = new URLSearchParams();
  for (const [field, key] of Object.entries(QUERY_KEYS)) {
    const value = filters[field];
    if (value !== null && value !== undefined && value !== "") query.set(key, String(value));
  }
  const lists: Record<string, string> = { makes: "mk", models: "md", exclude_makes: "xmk", exclude_fuels: "xfuel" };
  for (const [field, key] of Object.entries(lists)) {
    const value = filters[field];
    if (Array.isArray(value) && value.length) query.set(key, value.join(","));
  }
  const priorities = filters.priorities as Record<string, number> | undefined;
  if (priorities && Object.keys(priorities).length)
    query.set("pr", Object.entries(priorities).map(([k, v]) => `${k}:${v}`).join(","));
  if (filters.include_near_matches) query.set("near", "1");
  return query.has("max") ? `/ai-car-finder?${query}#finder` : null;
}

function readStored() {
  try {
    return window.sessionStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}
function writeStored(value: string | null) {
  try {
    if (value) window.sessionStorage.setItem(STORAGE_KEY, value);
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* private mode: the chat still works for this page view */
  }
}

export default function CarAdvisor() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [aiOn, setAiOn] = useState<boolean | null>(null);
  const conversation = useRef<string | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const stored = readStored();
    conversation.current = stored;
    const abort = new AbortController();
    fetch("/api/v1/advisor/status", { signal: abort.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => data && setAiOn(Boolean(data.ai)))
      .catch(() => {});
    // Restore this tab's chat (after a reload, or when the finder below remounts).
    if (stored)
      fetch(`/api/v1/advisor/${stored}`, { signal: abort.signal })
        .then((response) => {
          if (response.status === 404) {
            conversation.current = null;
            writeStored(null);
          }
          return response.ok ? response.json() : null;
        })
        .then((data) => data?.messages && setMessages(data.messages as Message[]))
        .catch(() => {});
    return () => abort.abort();
  }, []);

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    setError("");
    setDraft("");
    setMessages((old) => [...old, { role: "user", text: message }]);
    try {
      const response = await fetch("/api/v1/advisor/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, ...(conversation.current ? { conversation_id: conversation.current } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok)
        throw new Error(
          response.status === 429
            ? "You’re sending messages quickly. Wait a minute and try again."
            : typeof data.detail === "string"
              ? data.detail
              : "The advisor couldn’t reply. Please try again.",
        );
      conversation.current = data.conversation_id;
      writeStored(data.conversation_id);
      setMessages((old) => [
        ...old,
        {
          role: "advisor",
          text: data.reply,
          listings: data.listings ?? [],
          filters: data.filters ?? null,
          provider: data.provider,
          notice: data.notice,
          suggestions: data.suggestions ?? [],
        },
      ]);
      if (data.limit_reached) {
        conversation.current = null;
        writeStored(null);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The advisor couldn’t reply.");
      setMessages((old) => old.slice(0, -1));
      setDraft(message);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(draft);
  }

  function newChat() {
    const old = conversation.current;
    conversation.current = null;
    writeStored(null);
    setMessages([]);
    setError("");
    if (old) void fetch(`/api/v1/advisor/${old}`, { method: "DELETE" }).catch(() => {});
    input.current?.focus();
  }

  const lastFilters = [...messages].reverse().find((m) => m.role === "advisor" && m.filters)?.filters ?? null;
  const link = finderLink(lastFilters);

  return (
    <section aria-labelledby="advisor-heading" className="revv-card relative overflow-hidden rounded-3xl border border-blue-400/20">
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-blue-500/20 blur-3xl" />
      <div className="relative flex flex-wrap items-start justify-between gap-3 border-b border-white/10 p-5 sm:p-6">
        <div>
          <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300">
            <span aria-hidden="true" className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-300" />
            {aiOn === false ? "REVV advisor · quick matcher" : "REVV AI advisor"}
          </p>
          <h2 id="advisor-heading" className="mt-2 text-2xl font-semibold tracking-tight">
            Tell us about your life. We’ll find the car.
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-400">
            Describe how you’ll use it, who’s coming along and what you can spend. The advisor searches live REVV
            listings and explains the trade-offs.
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={newChat}
            disabled={busy}
            className="revv-glass min-h-10 rounded-full px-4 text-xs font-semibold text-slate-100 hover:border-blue-400/50 disabled:opacity-50"
          >
            New chat
          </button>
        )}
      </div>

      <div ref={log} className="relative max-h-[560px] space-y-5 overflow-y-auto p-5 sm:p-6" aria-live="polite">
        {messages.length === 0 && (
          <div className="grid gap-2 sm:grid-cols-2">
            {STARTERS.map((starter) => (
              <button
                key={starter}
                type="button"
                onClick={() => void send(starter)}
                className="revv-glass rounded-2xl p-4 text-left text-sm leading-6 text-slate-200 transition hover:border-blue-400/50 hover:bg-blue-500/10"
              >
                “{starter}”
              </button>
            ))}
          </div>
        )}
        {messages.map((message, index) =>
          message.role === "user" ? (
            <div key={index} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-blue-600 px-4 py-3 text-sm leading-6 text-white">
                {message.text}
              </p>
            </div>
          ) : (
            <div key={index} className="space-y-3">
              <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-white/10 bg-[#0b1729] px-4 py-3">
                <p className="whitespace-pre-wrap text-sm leading-7 text-slate-100">{message.text}</p>
                {message.notice && <p className="mt-2 text-[11px] text-amber-200">{message.notice}</p>}
              </div>
              {message.listings && message.listings.length > 0 && (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {message.listings.map((card) => (
                    <li key={card.id}>
                      <Link
                        href={card.listing_url}
                        className="revv-glass group flex gap-3 rounded-2xl p-2.5 transition hover:border-blue-400/50"
                      >
                        <span className="relative h-20 w-28 flex-none overflow-hidden rounded-xl bg-[#0b1627]">
                          {card.photo_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={card.photo_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                          ) : (
                            <CarPlaceholder bodyType={card.body_type} compact caption="No photo" />
                          )}
                          {card.is_demo && (
                            <span className="absolute inset-x-0 bottom-0 bg-amber-300 py-0.5 text-center text-[8px] font-black tracking-wider text-amber-950">
                              DEMO — NOT FOR SALE
                            </span>
                          )}
                        </span>
                        <span className="min-w-0 py-1">
                          <span className="block truncate text-sm font-semibold text-white group-hover:text-blue-200">{card.title}</span>
                          <span className="revv-price mt-1 block text-base font-semibold">{money(card.price_nzd)}</span>
                          <span className="mt-0.5 block truncate text-[11px] text-slate-400">
                            {card.mileage_km.toLocaleString("en-NZ")} km · {card.location}
                            {card.fuel_type ? ` · ${card.fuel_type}` : ""}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {index === messages.length - 1 && !busy && (message.suggestions ?? []).length > 0 && (
                <div className="flex flex-wrap gap-2" aria-label="Suggested next questions">
                  {(message.suggestions ?? []).map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void send(suggestion)}
                      className="min-h-9 rounded-full border border-cyan-300/25 bg-cyan-400/10 px-3.5 text-xs font-semibold text-cyan-100 transition hover:border-cyan-300/60 hover:bg-cyan-400/20"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ),
        )}
        {busy && (
          <div role="status" className="flex items-center gap-3 text-sm text-slate-400">
            <span className="flex gap-1" aria-hidden="true">
              {[0, 1, 2].map((dot) => (
                <span key={dot} className="h-1.5 w-1.5 animate-bounce rounded-full bg-cyan-300" style={{ animationDelay: `${dot * 120}ms` }} />
              ))}
            </span>
            Searching REVV listings…
          </div>
        )}
      </div>

      <form onSubmit={submit} className="relative border-t border-white/10 p-4 sm:p-5">
        {profile(lastFilters).length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5" aria-label="What the advisor is working from">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Working from</span>
            {profile(lastFilters).map((chip) => (
              <span key={chip} className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300">
                {chip}
              </span>
            ))}
          </div>
        )}
        {error && <p role="alert" className="mb-3 text-xs text-amber-200">{error}</p>}
        <div className="flex items-end gap-2">
          <label htmlFor="advisor-input" className="sr-only">Message the REVV advisor</label>
          <textarea
            id="advisor-input"
            ref={input}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send(draft);
              }
            }}
            rows={1}
            maxLength={1000}
            placeholder={messages.length ? "Ask a follow-up, e.g. “anything newer?”" : "What do you need a car for?"}
            className="max-h-36 min-h-12 flex-1 resize-none rounded-2xl border border-white/10 bg-[#081426] px-4 py-3 text-sm text-white placeholder:text-slate-400 focus:border-blue-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            className="min-h-12 rounded-2xl bg-blue-600 px-5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
          >
            Send
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>
            Answers use live REVV listings only. Check every car yourself and get a pre-purchase inspection.
            {aiOn ? " Powered by Claude." : ""}
          </span>
          {link && (
            <Link href={link} className="font-semibold text-blue-300 hover:text-blue-200">
              Open this search in the Smart Car Finder ↓
            </Link>
          )}
        </div>
      </form>
    </section>
  );
}
