import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Listing Performance | REVV",
  description: "Views, watchers, enquiries, offers and price guidance for your REVV listings.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
