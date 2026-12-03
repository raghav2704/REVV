"use client";

import { useState } from "react";
import { DataTable, LegendItem, SERIES, SURFACE, TableToggle, Tooltip, useElementWidth } from "@/components/charts/chartKit";

export type DomBucket = { label: string; yours: number; market: number };
export type DaysOnMarket = {
  buckets: DomBucket[];
  yours_count: number;
  market_count: number;
  yours_median_days: number | null;
  market_median_days: number | null;
  market_median_reliable: boolean;
  note: string;
};

const HEIGHT = 200;
const PAD = { top: 14, right: 8, bottom: 26, left: 34 };

/* Grouped histogram: share of your active listings vs the rest of REVV in each
   days-listed band. Shares (not counts) because the two groups differ in size;
   counts are in the tooltip and the table. */
export default function DaysOnMarketChart({ data }: { data: DaysOnMarket }) {
  const [wrapper, width] = useElementWidth<HTMLDivElement>(520, 260);
  const [active, setActive] = useState<{ bucket: number; series: "yours" | "market" } | null>(null);
  const [showTable, setShowTable] = useState(false);
  const share = (value: number, total: number) => (total ? (value / total) * 100 : 0);
  const shares = data.buckets.map((b) => ({ yours: share(b.yours, data.yours_count), market: share(b.market, data.market_count) }));
  const maxShare = Math.max(25, ...shares.flatMap((s) => [s.yours, s.market]));
  const top = Math.ceil(maxShare / 25) * 25;
  const innerWidth = width - PAD.left - PAD.right;
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const group = innerWidth / data.buckets.length;
  const bar = Math.min(26, (group - 10) / 2);
  const y = (value: number) => PAD.top + innerHeight - (value / top) * innerHeight;
  const current = active ? data.buckets[active.bucket] : null;
  const keys = ["market", "yours"] as const;

  const order = data.buckets.flatMap((_, bucket) => keys.map((series) => ({ bucket, series })));
  function move(delta: number) {
    const index = active ? order.findIndex((o) => o.bucket === active.bucket && o.series === active.series) : -1;
    setActive(order[Math.min(order.length - 1, Math.max(0, index + delta))]);
  }

  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
        <LegendItem color={SERIES.market} label={`Rest of REVV (${data.market_count})`} />
        <LegendItem color={SERIES.yours} label={`Your listings (${data.yours_count})`} />
      </div>
      <div
        ref={wrapper}
        className="relative rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60"
        tabIndex={0}
        role="img"
        aria-label={`Days listed. Your median ${data.yours_median_days ?? "unknown"} days, REVV median ${data.market_median_days ?? "unknown"} days. Use the arrow keys to read each bar.`}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
            event.preventDefault();
            move(event.key === "ArrowRight" ? 1 : -1);
          }
          if (event.key === "Escape") setActive(null);
        }}
        onBlur={() => setActive(null)}
        onPointerLeave={() => setActive(null)}
      >
        <svg width={width} height={HEIGHT} className="block touch-pan-y" aria-hidden="true">
          {[0, 0.5, 1].map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(top * t)} y2={y(top * t)} stroke="#ffffff" strokeOpacity={t === 0 ? 0.16 : 0.06} />
              <text x={PAD.left - 6} y={y(top * t) + 3.5} textAnchor="end" className="fill-slate-500 text-[10px] tabular">
                {Math.round(top * t)}%
              </text>
            </g>
          ))}
          {data.buckets.map((bucket, index) => {
            const center = PAD.left + group * index + group / 2;
            return (
              <g key={bucket.label}>
                {keys.map((series, k) => {
                  const value = shares[index][series];
                  const x = center + (k === 0 ? -bar - 1 : 1);
                  const isActive = active?.bucket === index && active.series === series;
                  const height = Math.max(0, y(0) - y(value));
                  return (
                    <g key={series} onPointerEnter={() => setActive({ bucket: index, series })} onPointerDown={() => setActive({ bucket: index, series })}>
                      {/* hit area larger than the mark */}
                      <rect x={x - 1} y={PAD.top} width={bar + 2} height={innerHeight} fill="transparent" />
                      {value > 0 && (
                        <path
                          d={`M${x},${y(0)} V${y(value) + Math.min(4, height)} q0,-4 4,-4 H${x + bar - 4} q4,0 4,4 V${y(0)} Z`}
                          fill={SERIES[series]}
                          stroke={isActive ? "#ffffff" : SURFACE}
                          strokeWidth={isActive ? 1.5 : 1}
                          opacity={active && !isActive ? 0.55 : 1}
                        />
                      )}
                    </g>
                  );
                })}
                <text x={center} y={HEIGHT - 8} textAnchor="middle" className="fill-slate-500 text-[10px]">
                  {bucket.label}
                </text>
              </g>
            );
          })}
        </svg>
        {current && active && (
          <Tooltip x={PAD.left + group * active.bucket + group / 2} y={2} width={width}>
            <p className="font-semibold text-white tabular">{Math.round(shares[active.bucket][active.series])}%</p>
            <p className="text-slate-300">
              {active.series === "yours" ? "Your listings" : "Rest of REVV"}: {current[active.series]} listed {current.label} days
            </p>
          </Tooltip>
        )}
        <p className="sr-only" aria-live="polite">
          {current && active
            ? `${active.series === "yours" ? "Your listings" : "Rest of REVV"}, ${current.label} days: ${current[active.series]} listings, ${Math.round(shares[active.bucket][active.series])}%`
            : ""}
        </p>
      </div>
      <p className="mt-1 text-xs text-slate-400 tabular">
        Median days listed: yours {data.yours_median_days ?? "—"} · REVV {data.market_median_days ?? "—"}
        {data.market_median_reliable ? "" : " (most REVV start dates are estimated, so treat it loosely)"} · days (x-axis) by share of
        listings (y-axis)
      </p>
      <TableToggle open={showTable} onToggle={() => setShowTable((value) => !value)} />
      {showTable && (
        <DataTable
          caption="Days listed, your listings vs the rest of REVV"
          head={["Days listed", "Yours", "Yours %", "REVV", "REVV %"]}
          rows={data.buckets.map((b, i) => [b.label, b.yours, `${Math.round(shares[i].yours)}%`, b.market, `${Math.round(shares[i].market)}%`])}
        />
      )}
    </div>
  );
}
