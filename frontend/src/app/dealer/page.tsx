import type { Metadata } from "next";
import DealerHub from "@/components/DealerHub";

export const metadata: Metadata = {
  title: "REVV for dealers",
  description: "Verified dealer accounts with AI trade-in appraisal and saved appraisals.",
};

export default function Dealer() {
  return <DealerHub />;
}
