import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Messages | REVV",
  description: "Your conversations with buyers and sellers on REVV.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
