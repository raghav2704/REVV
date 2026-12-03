"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

export type ViewPoint = { date: string; views: number };

const HEIGHT = 220;
const PAD = { top: 16, right: 12, bottom: 28, left: 34 };
const LINE = "#3d7bff"; // REVV accent; validated ≥3:1 against the dark card surface

function dayLabel(iso: string, withWeekday = false) {
  const date = new Date(`${iso}T00:00:00`);
  return date.toLocaleDateString("en-NZ", {
    ...(withWeekday ? { weekday: "short" } : {}),
    day: "numeric",
    month: "short",
  });
}

function niceMax(value: number) {
  if (value <= 4) return 4;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * magnitude * 4 >= value) ?? 10;
  return step * magnitude * 4;
}

/* Lightweight SVG area chart: one series, crosshair + tooltip, keyboard
   navigation and a table view. No chart library. */
export default function ViewsChart({ series }: { series: ViewPoint[] }) {
  const wrapper = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const gradientId = useId().replace(/:/g, "");

  useEffect(() => {
    const element = wrapper.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.max(280, Math.round(entry.contentRect.width)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const total = series.reduce((sum, point) => sum + point.views, 0);
  const maxValue = niceMax(Math.max(0, ...series.map((point) => point.views)));
  const innerWidth = width - PAD.left - PAD.right;
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;

  const points = useMemo(() => {
    const step = series.length > 1 ? innerWidth / (series.length - 1) : 0;
    return series.map((point, index) => ({
      ...point,
      x: PAD.left + index * step,
      y: PAD.top + innerHeight - (point.views / maxValue) * innerHeight,
    }));
  }, [series, innerWidth, innerHeight, maxValue]);

  if (series.length === 0) return null;

  const line = points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const baseline = PAD.top + innerHeight;
  const area = `${line} L${points[points.length - 1].x.toFixed(1)},${baseline} L${points[0].x.toFixed(1)},${baseline} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxValue * t));
  const labelEvery = Math.ceil(series.length / Math.max(2, Math.floor(innerWidth / 72)));
  const current = active === null ? null : points[active];

  function pick(clientX: number) {
    const rect = wrapper.current?.getBoundingClientRect();
    if (!rect || points.length === 0) return;
    const x = clientX - rect.left;
    const step = points.length > 1 ? innerWidth / (points.length - 1) : 1;
    setActive(Math.min(points.length - 1, Math.max(0, Math.round((x - PAD.left) / step))));
  }

  return (
    <div>
      <div
        ref={wrapper}
        className="relative outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60 rounded-xl"
        tabIndex={0}
        role="img"
        aria-label={`Listing views per day, ${series.length} days, ${total} views in total. Use the arrow keys to read each day.`}
        onPointerMove={(event) => pick(event.clientX)}
        onPointerDown={(event) => pick(event.clientX)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const delta = event.key === "ArrowLeft" ? -1 : 1;
            setActive((value) => Math.min(series.length - 1, Math.max(0, (value ?? series.length - 1) + (value === null ? 0 : delta))));
          }
          if (event.key === "Escape") setActive(null);
        }}
      >
        <svg width={width} height={HEIGHT} className="block touch-pan-y" aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={LINE} stopOpacity="0.28" />
              <stop offset="100%" stopColor={LINE} stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((tick) => {
            const y = PAD.top + innerHeight - (tick / maxValue) * innerHeight;
            return (
              <g key={tick}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y} y2={y} stroke="#ffffff" strokeOpacity={tick === 0 ? 0.16 : 0.06} />
                <text x={PAD.left - 8} y={y + 3.5} textAnchor="end" className="fill-slate-500 text-[10px] tabular">
                  {tick}
                </text>
              </g>
            );
          })}
          {points.map((point, index) =>
            index % labelEvery === 0 || index === points.length - 1 ? (
              (index === points.length - 1 || points.length - 1 - index >= labelEvery / 2) && (
                <text
                  key={point.date}
                  x={point.x}
                  y={HEIGHT - 8}
                  textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}
                  className="fill-slate-500 text-[10px]"
                >
                  {index === points.length - 1 ? "Today" : dayLabel(point.date)}
                </text>
              )
            ) : null
          )}
          <path d={area} fill={`url(#${gradientId})`} />
          <path d={line} fill="none" stroke={LINE} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {current && (
            <g>
              <line x1={current.x} x2={current.x} y1={PAD.top} y2={baseline} stroke="#ffffff" strokeOpacity={0.25} strokeDasharray="3 3" />
              <circle cx={current.x} cy={current.y} r={5} fill={LINE} stroke="#0d1626" strokeWidth={2} />
            </g>
          )}
        </svg>

        {current && (
          <div
            className="pointer-events-none absolute top-1 z-10 rounded-lg border border-white/10 bg-[#0b1322]/95 px-3 py-2 text-xs shadow-xl"
            style={{
              left: Math.min(Math.max(current.x - 60, 0), width - 132),
            }}
            aria-hidden="true"
          >
            <p className="text-slate-400">{dayLabel(current.date, true)}</p>
            <p className="mt-0.5 font-semibold text-white tabular">
              {current.views.toLocaleString("en-NZ")} view{current.views === 1 ? "" : "s"}
            </p>
          </div>
        )}

        {total === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-6">
            <p className="rounded-full border border-white/10 bg-[#0b1322]/90 px-4 py-2 text-xs text-slate-400">
              No views in this period yet
            </p>
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {current ? `${dayLabel(current.date, true)}: ${current.views} views` : ""}
        </p>
      </div>

      <button
        type="button"
        onClick={() => setShowTable((value) => !value)}
        className="mt-2 text-xs font-semibold text-slate-400 hover:text-white"
        aria-expanded={showTable}
      >
        {showTable ? "Hide table" : "Show as table"}
      </button>
      {showTable && (
        <div className="mt-2 max-h-56 overflow-auto rounded-xl border border-white/10">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Views per day</caption>
            <thead className="sticky top-0 bg-[#0d1626] text-slate-400">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">Date</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Views</th>
              </tr>
            </thead>
            <tbody>
              {[...series].reverse().map((point) => (
                <tr key={point.date} className="border-t border-white/5">
                  <td className="px-3 py-1.5 text-slate-300">{dayLabel(point.date, true)}</td>
                  <td className="px-3 py-1.5 text-right text-white tabular">{point.views}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
