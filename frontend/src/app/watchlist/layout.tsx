import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Watchlist | REVV",
  description: "Cars you've saved on REVV.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
