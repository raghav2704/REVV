
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const API = "";

export default function DealsNavLinks() {
  const pathname = usePathname();
  const [pending, setPending] = useState(0);

  useEffect(() => {
    let active = true;

    async function refresh() {
      try {
        const response = await fetch(
          `${API}/api/v1/deals/notifications/summary`,
          {
            credentials: "include",
            cache: "no-store",
          }
        );

        if (!response.ok) return;

        const data = await response.json();

        if (active) {
          setPending(Number(data.offers_awaiting_response || 0));
        }
      } catch {
        // Navigation should remain usable without notifications.
      }
    }

    void refresh();

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }, 10000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <>
      <Link
        href="/watchlist"
        aria-current={pathname === "/watchlist" ? "page" : undefined}
        className="revv-nav-link"
      >
        Watchlist
      </Link>

      <Link
        href="/offers"
        aria-current={pathname === "/offers" ? "page" : undefined}
        className="revv-nav-link"
      >
        Offers

        {pending > 0 && (
          <span className="revv-badge">
            {pending > 99 ? "99+" : pending}
            <span className="sr-only"> pending</span>
          </span>
        )}
      </Link>

      <Link
        href="/seller-studio"
        aria-current={pathname?.startsWith("/seller-studio") ? "page" : undefined}
        className="revv-nav-link"
      >
        Seller Studio
      </Link>
    </>
  );
}
