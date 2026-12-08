"use client";

import { useEffect, useState } from "react";

/* "loading" | "in" | "out": whether the visitor has a valid REVV session. */
export function useSignedIn() {
  const [state, setState] = useState<"loading" | "in" | "out">("loading");
  useEffect(() => {
    let live = true;
    fetch("/api/v1/auth/me", { credentials: "include", cache: "no-store" })
      .then((response) => live && setState(response.ok ? "in" : "out"))
      .catch(() => live && setState("out"));
    return () => { live = false; };
  }, []);
  return state;
}
