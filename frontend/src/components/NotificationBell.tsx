"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

type Notification = {
  id: number;
  kind: string;
  title: string;
  body: string;
  link: string;
  created_at: string;
  read_at: string | null;
};

const ICON: Record<string, string> = {
  message: "✉",
  offer: "$",
  counter: "⇄",
  accepted: "✓",
  declined: "✕",
  withdrawn: "↩",
  expired: "◷",
  price_drop: "↓",
};

function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/* Bell with unread count; polls gently while the tab is visible. */
export default function NotificationBell() {
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[] | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  const refreshCount = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/notifications/unread", { credentials: "include", cache: "no-store" });
      if (response.ok) setUnread((await response.json()).unread ?? 0);
    } catch {
      /* offline: keep the last count */
    }
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => void refreshCount(), 0);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshCount();
    }, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [refreshCount]);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !panel.current?.contains(event.target as Node))
        setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (!next) return;
    try {
      const response = await fetch("/api/v1/notifications", { credentials: "include", cache: "no-store" });
      if (response.ok) {
        const data = await response.json();
        setItems(data.data ?? []);
        setUnread(data.unread ?? 0);
      }
    } catch {
      setItems([]);
    }
  }

  async function markRead(body: { ids?: number[]; all?: boolean }) {
    try {
      const response = await fetch("/api/v1/notifications/read", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (response.ok) setUnread((await response.json()).unread ?? 0);
    } catch {
      /* ignore */
    }
  }

  async function openItem(item: Notification) {
    setOpen(false);
    if (!item.read_at) await markRead({ ids: [item.id] });
    router.push(item.link);
  }

  return (
    <div ref={panel} className="relative">
      <button
        type="button"
        onClick={() => void toggle()}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-white/10 text-zinc-200 transition hover:border-blue-400/50 hover:text-white"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15L6 16z" />
          <path d="M10 20a2 2 0 004 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-blue-500 px-1.5 text-center text-[10px] font-bold leading-5 text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          className="absolute right-0 top-12 z-50 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-white/10 bg-[#0b1527] shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
            <p className="text-sm font-semibold text-white">Notifications</p>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => {
                  void markRead({ all: true });
                  setItems((old) => old?.map((item) => ({ ...item, read_at: item.read_at ?? new Date().toISOString() })) ?? old);
                }}
                className="text-xs font-semibold text-blue-300 hover:text-blue-200"
              >
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {items === null ? (
              <p className="px-4 py-6 text-sm text-slate-400">Loading…</p>
            ) : items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-sm font-semibold text-slate-200">You’re all caught up</p>
                <p className="mt-1 text-xs text-slate-500">Offers, messages and price drops on cars you watch show up here.</p>
              </div>
            ) : (
              <ul>
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => void openItem(item)}
                      className={`flex w-full gap-3 px-4 py-3 text-left transition hover:bg-white/5 ${item.read_at ? "" : "bg-blue-500/[0.06]"}`}
                    >
                      <span
                        aria-hidden="true"
                        className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-blue-500/15 text-sm text-blue-200"
                      >
                        {ICON[item.kind] ?? "•"}
                      </span>
                      <span className="min-w-0">
                        <span className={`block text-sm ${item.read_at ? "text-slate-300" : "font-semibold text-white"}`}>
                          {item.title}
                        </span>
                        {item.body && <span className="block truncate text-xs text-slate-400">{item.body}</span>}
                        <span className="mt-0.5 block text-[11px] text-slate-500">{ago(item.created_at)}</span>
                      </span>
                      {!item.read_at && <span className="ml-auto mt-2 h-2 w-2 flex-none rounded-full bg-blue-400" aria-label="Unread" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-white/10 px-4 py-2.5 text-right">
            <Link href="/offers" onClick={() => setOpen(false)} className="text-xs font-semibold text-slate-400 hover:text-white">
              Deal Room →
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
