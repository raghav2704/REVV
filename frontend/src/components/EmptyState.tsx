import type { ReactNode } from "react";
import RevvCarMark from "@/components/RevvCarMark";

/*
 * One empty-state pattern for the whole site: the REVV car mark (turns on hover),
 * a short title, one line of help and an optional action.
 */
export default function EmptyState({
  title,
  detail,
  action,
  className = "",
}: {
  title: string;
  detail?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center px-6 py-10 text-center ${className}`}>
      <span className="relative flex h-16 w-24 items-center justify-center">
        <span aria-hidden="true" className="absolute inset-x-2 bottom-1 h-6 rounded-full bg-blue-500/20 blur-xl" />
        <RevvCarMark size={84} motion="hover" />
      </span>
      <p className="mt-3 font-semibold text-white">{title}</p>
      {detail && <p className="mt-1.5 max-w-xs text-sm leading-6 text-slate-400">{detail}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
