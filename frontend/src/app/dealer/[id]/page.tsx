import type { Metadata } from "next";
import { notFound } from "next/navigation";
import DealerWorkspace from "@/components/dealer/DealerWorkspace";

export const metadata: Metadata = {
  title: "Dealership | REVV",
  robots: { index: false, follow: false },
};

export default async function DealerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  return <DealerWorkspace orgId={Number(id)} />;
}
