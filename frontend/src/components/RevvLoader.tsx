import RevvCarMark from "@/components/RevvCarMark";

/* Full-section loading state: the car turns while content loads (static under reduced motion). */
export default function RevvLoader({ label = "Loading", className = "" }: { label?: string; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={`flex flex-col items-center justify-center gap-3 py-20 text-sm text-slate-400 ${className}`}>
      <span className="relative flex items-center justify-center">
        <span aria-hidden="true" className="absolute inset-x-3 bottom-0 h-5 rounded-full bg-cyan-400/20 blur-xl" />
        <RevvCarMark size={96} motion="spin" speed={1.6} />
      </span>
      <span>{label}…</span>
    </div>
  );
}
