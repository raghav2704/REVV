import RevvCarMark from "@/components/RevvCarMark";

/* The REVV lockup: 3D car mark + wordmark. Purely visual; the parent link carries the name. */
export default function RevvLogo({ motion = "intro", size = 50 }: { motion?: "intro" | "hover" | "static"; size?: number }) {
  return (
    <span className="inline-flex items-center gap-2" aria-hidden="true">
      <span className="relative -my-3 -ml-1 flex items-center">
        <span className="absolute inset-x-1 bottom-1 h-3 rounded-full bg-blue-500/25 blur-md" />
        <RevvCarMark size={size} motion={motion} className="relative" />
      </span>
      <span className="text-3xl font-black tracking-[-0.08em]">
        REV<span className="bg-gradient-to-br from-blue-400 to-cyan-300 bg-clip-text text-transparent">V</span>
      </span>
    </span>
  );
}
