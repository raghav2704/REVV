import type { Metadata } from "next";
import SavedSearches from "@/components/SavedSearches";

export const metadata: Metadata = {
  title: "Saved searches | REVV",
  description: "Your saved Smart Car Finder searches and new matching listings.",
};

export default function SavedSearchesPage() {
  return <SavedSearches />;
}
