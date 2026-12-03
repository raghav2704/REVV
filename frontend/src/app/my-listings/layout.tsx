import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "My listings | REVV",
  description: "Manage your vehicle listings on REVV.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
