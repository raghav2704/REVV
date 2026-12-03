"use client";

import { useState } from "react";
import { DataTable, ORDINAL, TableToggle } from "@/components/charts/chartKit";

export type FunnelStage = { stage: "views" | "watchers" | "enquiries" | "offers"; count: number; rate_from_previous_pct: number | null };

const LABELS: Record<FunnelStage["stage"], string> = {
  views: "Views",
  watchers: "Watchlist adds",
  enquiries: "Enquiries",
  offers: "Offers",
};

/* Horizontal funnel: one bar per stage on a shared linear scale (an ordinal blue
   ramp, light to dark), the count as a direct label and the step rate between
   stages. Each bar is focusable and hoverable; a table view is available. */
export default function FunnelChart({ stages, caption }: { stages: FunnelStage[]; caption: string }) {
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  // Views usually dwarf the later stages; "engagement" rescales to them and marks the views bar as off-scale.
  const [scale, setScale] = useState<"all" | "engagement">("all");
  const engagementMax = Math.max(1, ...stages.slice(1).map((stage) => stage.count));
  const max = scale === "all" ? Math.max(1, ...stages.map((stage) => stage.count)) : engagementMax;
  const first = stages[0]?.count ?? 0;

  return (
    <div>
      <div className="mb-3 flex items-center gap-2 text-[11px] text-slate-400">
        <span>Scale</span>
        <div role="radiogroup" aria-label="Funnel scale" className="inline-flex rounded-lg border border-white/10 p-0.5">
          {(
            [
              ["all", "All stages"],
              ["engagement", "Zoom past views"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={scale === value}
              onClick={() => setScale(value)}
              className={`min-h-8 rounded-md px-2.5 font-semibold ${scale === value ? "bg-white/10 text-white" : "hover:text-white"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <ol className="space-y-2.5" aria-label={caption}>
        {stages.map((stage, index) => {
          const offScale = stage.count > max;
          const share = Math.min(100, (stage.count / max) * 100);
          const overall = index && first ? Math.round((stage.count / first) * 1000) / 10 : null;
          const detail =
            index === 0
              ? `${stage.count} in this period`
              : stage.rate_from_previous_pct === null
                ? `No ${LABELS[stages[index - 1].stage].toLowerCase()} to compare`
                : `${stage.rate_from_previous_pct}% of ${LABELS[stages[index - 1].stage].toLowerCase()}`;
          return (
            <li key={stage.stage}>
              <button
                type="button"
                className={`group block w-full rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 ${active === index ? "bg-white/[0.03]" : ""}`}
                onPointerEnter={() => setActive(index)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
                aria-label={`${LABELS[stage.stage]}: ${stage.count}. ${detail}${overall !== null ? `, ${overall}% of views` : ""}.`}
              >
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="font-semibold text-slate-200">{LABELS[stage.stage]}</span>
                  <span className="text-slate-400 tabular">
                    {index > 0 && stage.rate_from_previous_pct !== null && (
                      <span className="mr-2 text-slate-300">→ {stage.rate_from_previous_pct}%</span>
                    )}
                    {offScale && <span className="mr-2 text-[10px] text-slate-500">bar off scale</span>}
                    <span className="text-sm font-semibold text-white">{stage.count.toLocaleString("en-NZ")}</span>
                  </span>
                </div>
                <div className="mt-1.5 h-3 rounded bg-white/[0.04]">
                  <div
                    className="h-3 rounded transition-[width] duration-500 group-hover:brightness-110"
                    style={{
                      width: `${stage.count ? Math.max(1.5, share) : 0}%`,
                      background: ORDINAL[Math.min(index, ORDINAL.length - 1)],
                      ...(offScale ? { maskImage: "linear-gradient(90deg, #000 88%, transparent)" } : {}),
                    }}
                  />
                </div>
                <p className={`mt-1 text-[11px] text-slate-400 ${active === index ? "" : "sr-only"}`}>
                  {detail}
                  {overall !== null ? ` · ${overall}% of views` : ""}
                </p>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="mt-2">
        <TableToggle open={showTable} onToggle={() => setShowTable((value) => !value)} />
      </div>
      {showTable && (
        <DataTable
          caption={caption}
          head={["Stage", "Count", "Rate from previous"]}
          rows={stages.map((stage) => [
            LABELS[stage.stage],
            stage.count,
            stage.rate_from_previous_pct === null ? "—" : `${stage.rate_from_previous_pct}%`,
          ])}
        />
      )}
    </div>
  );
}
