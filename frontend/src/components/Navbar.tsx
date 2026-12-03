
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import MessagesNavLink from "@/components/MessagesNavLink";
import DealsNavLinks from "@/components/DealsNavLinks";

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

  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.07] bg-[#060b14]/80 text-white backdrop-blur-xl backdrop-saturate-150">
      <nav className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 px-5 py-3 sm:px-6 md:py-4">
        {/* REVV LOGO */}

        <Link
          href="/"
          className="text-3xl font-black tracking-[-0.08em]"
          aria-label="REVV home"
        >
          REV<span className="bg-gradient-to-br from-blue-400 to-cyan-300 bg-clip-text text-transparent">V</span>
        </Link>

        {/* MOBILE MENU TOGGLE */}

        <button
          type="button"
          className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/15 md:hidden"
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
          className={`${menuOpen ? "flex" : "hidden"} w-full flex-col items-start gap-4 border-t border-white/10 py-4 text-sm font-medium md:flex md:w-auto md:flex-row md:flex-wrap md:items-center md:gap-6 md:border-0 md:py-0`}
        >
          <Link
            href="/#explore"
            className="text-zinc-300 transition hover:text-white"
          >
            Explore Cars
          </Link>

          <Link
            href="/ai-car-finder"
            aria-current={pathname === "/ai-car-finder" ? "page" : undefined}
            className={`group inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition ${pathname === "/ai-car-finder" ? "border-cyan-300/50 bg-cyan-400/10 text-cyan-100" : "border-blue-400/30 bg-blue-500/10 text-blue-100 hover:border-blue-300/60 hover:bg-blue-500/20"}`}
          >
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-cyan-300 opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-cyan-300" />
            </span>
            Smart Car Finder
          </Link>

          {loading ? (
            <span className="text-zinc-500">
              Checking account...
            </span>
          ) : user ? (
            <>
              {/* MY LISTINGS */}

              <Link
                href="/my-listings"
                className="transition hover:text-blue-400"
              >
                My Listings
              </Link>

              {/* REVV MESSAGES */}

              <Link href="/saved-searches" className="transition hover:text-blue-400">
                Saved searches
              </Link>

              <MessagesNavLink />
              <DealsNavLinks />
              

              {/* ADMIN DASHBOARD */}

              {user.role === "admin" && (
                <Link
                  href="/admin"
                  className="font-bold text-blue-400 transition hover:text-blue-300"
                >
                  Admin Dashboard
                </Link>
              )}

              {/* ACCOUNT */}

              <Link href="/account" className="flex items-center gap-2 transition hover:opacity-90" aria-label="Your account">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-sm font-bold">
                  {user.full_name.charAt(0).toUpperCase()}
                </div>

                <span className="hidden max-w-32 truncate text-zinc-300 md:block">
                  {user.full_name.split(" ")[0]}
                </span>
              </Link>

              {/* LOGOUT */}

              <button
                type="button"
                onClick={() => void logout()}
                disabled={loggingOut}
                className="rounded-lg border border-white/20 px-4 py-2.5 font-semibold transition hover:bg-white/10 disabled:opacity-50"
              >
                {loggingOut ? "Logging out..." : "Logout"}
              </button>
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="transition hover:text-blue-400"
              >
                Login
              </Link>

              <Link
                href="/register"
                className="transition hover:text-blue-400"
              >
                Sign Up
              </Link>
            </>
          )}

          {/* SELL YOUR CAR */}

          <Link
            href={user ? "/sell" : "/login"}
            className="revv-btn-primary rounded-lg px-5 py-2.5 font-semibold"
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
