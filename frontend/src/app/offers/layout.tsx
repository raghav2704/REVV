import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Deal Room | REVV",
  description: "Offers and negotiations on REVV.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
