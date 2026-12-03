import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign in | REVV",
  description: "Sign in to your REVV account.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
