import type { Metadata } from "next";
import SmartCarFinder from "@/components/SmartCarFinder";

export const metadata: Metadata = {
  title: "Smart Car Finder | REVV",
  description:
    "Chat with REVV's AI car advisor or use the Smart Car Finder to find active listings that fit your life, budget and preferences.",
};

export default async function CarFinderPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  // A shared finder link restores its search (validated again by the API).
  const params = await searchParams;
  const initial: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    const text = Array.isArray(value) ? value[0] : value;
    if (typeof text === "string" && text.length <= 1000) initial[key] = text;
  }
  // Keyed by the query so "Open in Smart Car Finder" from the advisor remounts it
  // with the advisor's filters.
  return <SmartCarFinder key={new URLSearchParams(initial).toString()} initial={initial} />;
}
