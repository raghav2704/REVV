import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Seller Studio | REVV",
  description: "Your listings' views, enquiries and offers on REVV.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
