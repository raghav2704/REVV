
"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const API = "";

type Thread = {
  id: number;
  unread_count: number;
};

export default function MessagesNavLink() {
  const pathname = usePathname();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let active = true;

    async function refresh() {
      try {
        const response = await fetch(
          `${API}/api/v1/messages/conversations`,
          {
            credentials: "include",
            cache: "no-store",
          }
        );

        if (!response.ok) {
          if (active) setUnread(0);
          return;
        }

        const result: { data: Thread[] } =
          await response.json();

        if (!active || !Array.isArray(result.data)) {
          return;
        }

        setUnread(
          result.data.reduce(
            (sum, thread) =>
              sum + Number(thread.unread_count || 0),
            0
          )
        );
      } catch {
        // Keep the navigation usable during API interruptions.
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
    <Link
      href="/messages"
      aria-current={pathname === "/messages" ? "page" : undefined}
      className="revv-nav-link"
    >
      Messages

      {unread > 0 && (
        <span className="revv-badge">
          {unread > 99 ? "99+" : unread}
          <span className="sr-only"> unread</span>
        </span>
      )}
    </Link>
  );
}
