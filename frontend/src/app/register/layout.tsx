import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Create an account | REVV",
  description: "Join REVV to save cars, message sellers and make offers.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
