"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/* Chart palette, validated with the dataviz validator against REVV's dark card
   surface #0d1626 (categorical all-pairs for 3 slots; ordinal 4-step blue ramp).
   Colour follows the entity everywhere: "your listings" are always orange. */
export const SERIES = { market: "#3987e5", yours: "#d95926", third: "#199e70" } as const;
export const ORDINAL = ["#86b6ef", "#5598e7", "#2a78d6", "#1c5cab"] as const;
export const SURFACE = "#0d1626";

export function useElementWidth<T extends HTMLElement>(fallback = 640, min = 260) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(min, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, [min]);
  return [ref, width] as const;
}

export function niceMax(value: number, steps = 4) {
  if (value <= steps) return steps;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * magnitude * steps >= value) ?? 10;
  return step * magnitude * steps;
}

/* Rounded axis range and ticks covering [min, max]. */
export function niceRange(min: number, max: number, steps = 4): { low: number; high: number; ticks: number[] } {
  if (min === max) {
    min = min * 0.9;
    max = max * 1.1 || 1;
  }
  const raw = (max - min) / steps;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((s) => s * magnitude >= raw) ?? 10) * magnitude;
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = low; value <= high + step / 2; value += step) ticks.push(Math.round(value));
  return { low, high, ticks };
}

export const compactMoney = (value: number) =>
  Math.abs(value) >= 1000 ? `$${(value / 1000).toFixed(value % 1000 === 0 || value >= 100_000 ? 0 : 1)}k` : `$${value}`;
export const compactKm = (value: number) => (value >= 1000 ? `${Math.round(value / 1000)}k` : `${value}`);

export function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const boxWidth = 176;
  return (
    <div
      className="pointer-events-none absolute z-10 rounded-lg border border-white/10 bg-[#0b1322]/95 px-3 py-2 text-xs shadow-xl"
      style={{ left: Math.min(Math.max(x - boxWidth / 2, 0), Math.max(0, width - boxWidth)), top: Math.max(0, y), width: boxWidth }}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}

export function LegendItem({
  color,
  label,
  shape = "rect",
}: {
  color: string;
  label: string;
  shape?: "rect" | "dot" | "diamond" | "line" | "band";
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
      <svg width="12" height="12" aria-hidden="true">
        {shape === "rect" && <rect x="1" y="1" width="10" height="10" rx="2" fill={color} />}
        {shape === "band" && <rect x="0" y="2" width="12" height="8" fill={color} fillOpacity="0.22" stroke={color} strokeOpacity="0.5" />}
        {shape === "dot" && <circle cx="6" cy="6" r="4.5" fill={color} />}
        {shape === "diamond" && <rect x="2.5" y="2.5" width="7" height="7" fill={color} transform="rotate(45 6 6)" />}
        {shape === "line" && <line x1="0" x2="12" y1="6" y2="6" stroke={color} strokeWidth="2" strokeDasharray="3 2" />}
      </svg>
      {label}
    </span>
  );
}

export function TableToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} className="min-h-9 text-xs font-semibold text-slate-400 hover:text-white">
      {open ? "Hide table" : "Show as table"}
    </button>
  );
}

export function DataTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-white/10">
      <table className="w-full text-left text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 bg-[#0d1626] text-slate-400">
          <tr>
            {head.map((cell, index) => (
              <th key={cell} scope="col" className={`px-3 py-2 font-semibold ${index ? "text-right" : ""}`}>
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-t border-white/5">
              {row.map((cell, index) => (
                <td key={index} className={`px-3 py-1.5 ${index ? "text-right text-white tabular" : "text-slate-300"}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
