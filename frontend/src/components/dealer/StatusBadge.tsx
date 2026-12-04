/* Verification status of a dealership. */
const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Awaiting verification", tone: "border-amber-300/30 bg-amber-300/10 text-amber-100" },
  verified: { label: "Verified dealer", tone: "border-emerald-400/30 bg-emerald-400/10 text-emerald-100" },
  rejected: { label: "Not approved", tone: "border-red-400/30 bg-red-400/10 text-red-100" },
  suspended: { label: "Suspended", tone: "border-red-400/30 bg-red-400/10 text-red-100" },
};

export default function StatusBadge({ status }: { status: string }) {
  const style = STATUS[status] ?? STATUS.pending;
  return <span className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${style.tone}`}>{style.label}</span>;
}

