
"use client";

import NotificationBell from "@/components/NotificationBell";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import MessagesNavLink from "@/components/MessagesNavLink";
import DealsNavLinks from "@/components/DealsNavLinks";
import RevvLogo from "@/components/RevvLogo";

const API = "";

type User = {
  id: number;
  full_name: string;
  email: string;
  role: string;
};

export default function Navbar() {
  const pathname = usePathname();

  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;

    async function checkSession() {
      setLoading(true);

      try {
        const response = await fetch(
          `${API}/api/v1/auth/me`,
          {
            credentials: "include",
            cache: "no-store",
          }
        );

        if (!active) return;

        if (response.ok) {
          const account: User = await response.json();

          if (active) {
            setUser(account);
            setError("");
          }
        } else {
          setUser(null);

          if (response.status !== 401) {
            setError("Account status unavailable");
          }
        }
      } catch {
        if (active) {
          setError("Cannot connect to REVV API");
          setUser(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void checkSession();

    return () => {
      active = false;
    };
  }, [pathname]);

  async function logout() {
    if (loggingOut) return;

    setLoggingOut(true);
    setError("");

    try {
      const response = await fetch(
        `${API}/api/v1/auth/logout`,
        {
          method: "POST",
          credentials: "include",
        }
      );

      if (!response.ok) {
        throw new Error("Logout failed");
      }

      setUser(null);
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- full reload after an auth change deliberately clears all client state from the previous session
      window.location.assign("/login");
    } catch {
      setError("Unable to log out. Please try again.");
      setLoggingOut(false);
    }
  }

  // Signed in there are more links: below 1024px they go behind the menu
  // button rather than wrapping onto a second row.
  const wide = Boolean(user);

  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.07] bg-[#060b14]/80 text-white backdrop-blur-xl backdrop-saturate-150">
      <nav className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 px-5 py-3 sm:px-6 md:py-4">
        {/* REVV LOGO */}

        <Link href="/" className="rounded-lg" aria-label="REVV home">
          <RevvLogo />
        </Link>

        {/* MOBILE MENU TOGGLE */}

        <button
          type="button"
          className={`revv-press flex h-11 w-11 items-center justify-center rounded-lg border border-white/15 hover:bg-white/5 ${wide ? "lg:hidden" : "md:hidden"}`}
          aria-expanded={menuOpen}
          aria-controls="revv-nav-links"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          onClick={() => setMenuOpen((open) => !open)}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            {menuOpen ? (
              <path d="M5 5l10 10M15 5L5 15" />
            ) : (
              <path d="M3 6h14M3 10h14M3 14h14" />
            )}
          </svg>
        </button>

        {/* NAVIGATION */}

        <div
          id="revv-nav-links"
          onClick={(event) => {
            if ((event.target as HTMLElement).closest("a")) setMenuOpen(false);
          }}
          className={`${menuOpen ? "flex" : "hidden"} revv-nav-menu w-full flex-col items-start gap-1 border-t border-white/10 py-3 text-sm font-medium ${wide ? "revv-nav-menu-wide lg:flex lg:w-auto lg:flex-row lg:items-center lg:gap-x-5 lg:border-0 lg:py-0" : "md:flex md:w-auto md:flex-row md:flex-wrap md:items-center md:gap-x-5 md:border-0 md:py-0"}`}
        >
          <Link href="/#explore" className="revv-nav-link">
            Explore Cars
          </Link>

          <Link
            href="/ai-car-finder"
            aria-current={pathname === "/ai-car-finder" ? "page" : undefined}
            className={`group my-1.5 inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold ${wide ? "lg:my-0 lg:min-h-0" : "md:my-0 md:min-h-0"} transition ${pathname === "/ai-car-finder" ? "border-cyan-300/50 bg-cyan-400/10 text-cyan-100" : "border-blue-400/30 bg-blue-500/10 text-blue-100 hover:border-blue-300/60 hover:bg-blue-500/20"}`}
          >
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-300 opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-300" />
            </span>
            Smart Car Finder
          </Link>

          <Link
            href="/valuation"
            aria-current={pathname === "/valuation" ? "page" : undefined}
            className="revv-nav-link"
          >
            Value My Car
          </Link>

          {loading ? (
            <span role="status" className="flex min-h-11 items-center md:min-h-0">
              <span aria-hidden="true" className="revv-skeleton block h-4 w-28 rounded-full" />
              <span className="sr-only">Checking your account</span>
            </span>
          ) : user ? (
            <>
              <MessagesNavLink />
              <DealsNavLinks />

              <NotificationBell />

              <AccountMenu
                user={user}
                pathname={pathname}
                loggingOut={loggingOut}
                onLogout={() => void logout()}
              />
            </>
          ) : (
            <>
              <Link
                href="/login"
                aria-current={pathname === "/login" ? "page" : undefined}
                className="revv-nav-link"
              >
                Login
              </Link>

              <Link
                href="/register"
                aria-current={pathname === "/register" ? "page" : undefined}
                className="revv-nav-link"
              >
                Sign Up
              </Link>
            </>
          )}

          {/* SELL YOUR CAR */}

          <Link
            href={user ? "/sell" : "/login"}
            className={`revv-btn-primary mt-2 inline-flex min-h-11 items-center rounded-lg px-5 font-semibold ${wide ? "lg:mt-0 lg:min-h-10" : "md:mt-0 md:min-h-10"}`}
          >
            Sell Your Car
          </Link>
        </div>
      </nav>

      {/* ERROR MESSAGE */}

      {error && (
        <div
          role="alert"
          className="bg-red-950/70 px-6 py-2 text-center text-xs text-red-200"
        >
          {error}
        </div>
      )}
    </header>
  );
}

/*
 * Account links. In the phone menu they are listed flat; from 1024px they
 * fold into a disclosure under the avatar so the header stays on one row.
 */
function AccountMenu({ user, pathname, loggingOut, onLogout }: {
  user: User;
  pathname: string;
  loggingOut: boolean;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const first = user.full_name.split(" ")[0];

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); buttonRef.current?.focus(); }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const links = [
    { href: "/account", label: "Your account" },
    { href: "/my-listings", label: "My listings" },
    { href: "/saved-searches", label: "Saved searches" },
    { href: "/dealer", label: "Dealer mode" },
    ...(user.role === "admin" ? [{ href: "/admin", label: "Admin dashboard" }] : []),
  ];
  const avatar = (
    <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500 to-blue-700 text-sm font-bold ring-1 ring-white/20">
      {user.full_name.charAt(0).toUpperCase()}
    </span>
  );

  return (
    <>
      {/* Phone/tablet menu: flat list. */}
      <div className="flex w-full flex-col border-t border-white/10 pt-2 lg:hidden">
        <span className="flex min-h-11 items-center gap-2 text-zinc-300">{avatar}{user.full_name}</span>
        {links.map((link) => (
          <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined} className="revv-nav-link">
            {link.label}
          </Link>
        ))}
        <button type="button" onClick={onLogout} disabled={loggingOut} className="revv-press mt-1 min-h-11 self-start rounded-lg border border-white/20 px-4 font-semibold hover:bg-white/10 disabled:opacity-50">
          {loggingOut ? "Logging out…" : "Log out"}
        </button>
      </div>

      {/* Desktop: avatar disclosure. */}
      <div ref={wrapRef} className="relative hidden lg:block">
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls="revv-account-menu"
          onClick={() => setOpen((value) => !value)}
          className={`revv-press flex items-center gap-1.5 rounded-full p-0.5 pr-2 hover:bg-white/10 ${open || links.some((link) => link.href === pathname) ? "bg-white/10" : ""}`}
        >
          {avatar}
          <span className="sr-only">Account menu for {first}</span>
          <svg viewBox="0 0 20 20" aria-hidden="true" className={`h-3.5 w-3.5 text-zinc-400 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8l5 5 5-5" /></svg>
        </button>

        {open && (
          <div
            id="revv-account-menu"
            className="revv-rise absolute right-0 top-full z-50 mt-3 w-60 overflow-hidden rounded-2xl border border-white/10 bg-[#0d1626] p-1.5 shadow-2xl shadow-black/60"
            onClick={(event) => { if ((event.target as HTMLElement).closest("a")) setOpen(false); }}
          >
            <div className="px-3 pb-2 pt-2.5">
              <p className="truncate text-sm font-semibold text-white">{user.full_name}</p>
              <p className="truncate text-xs text-slate-400">{user.email}</p>
            </div>
            <div className="my-1 h-px bg-white/10" />
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                aria-current={pathname === link.href ? "page" : undefined}
                className="flex min-h-10 items-center rounded-xl px-3 text-sm text-zinc-200 transition hover:bg-white/[0.06] hover:text-white aria-[current=page]:bg-blue-500/10 aria-[current=page]:text-blue-200"
              >
                {link.label}
              </Link>
            ))}
            <div className="my-1 h-px bg-white/10" />
            <button
              type="button"
              onClick={onLogout}
              disabled={loggingOut}
              className="flex min-h-10 w-full items-center rounded-xl px-3 text-left text-sm text-zinc-200 transition hover:bg-white/[0.06] hover:text-white disabled:opacity-50"
            >
              {loggingOut ? "Logging out…" : "Log out"}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
