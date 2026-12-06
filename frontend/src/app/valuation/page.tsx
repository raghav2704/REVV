import type { Metadata } from "next";
import ValuationPage from "@/components/ValuationPage";

export const metadata: Metadata = {
  title: "Value my car | REVV",
  description: "Upload photos of your car for an AI-assisted estimate based on similar cars listed on REVV.",
};

export default function Valuation() {
  return <ValuationPage />;
}
