"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  DataTable,
  LegendItem,
  SERIES,
  SURFACE,
  TableToggle,
  Tooltip,
  compactKm,
  compactMoney,
  niceRange,
  useElementWidth,
} from "@/components/charts/chartKit";

export type ScatterComparable = {
  id: number;
  title: string;
  year: number;
  mileage_km: number;
  price_nzd: number;
  adjusted_price_nzd: number;
  is_demo: boolean;
};

type Props = {
  comparables: ScatterComparable[];
  yourPrice: number;
  yourKm: number;
  yourYear: number;
  low: number;
  high: number;
  mid: number;
};

const HEIGHT = 260;
const PAD = { top: 14, right: 14, bottom: 34, left: 48 };
const money = (value: number) => `$${value.toLocaleString("en-NZ")}`;

/* Price position vs the market: comparable listings by kilometres (x) and price
   (y), with your car as an orange diamond and the estimated range as a band.
   Toggle between asking prices and prices adjusted to your car's year and km.
   Points have 24px hit areas, arrow keys step through them, Enter opens one. */
export default function MarketScatter({ comparables, yourPrice, yourKm, yourYear, low, high, mid }: Props) {
  const router = useRouter();
  const [wrapper, width] = useElementWidth<HTMLDivElement>(560, 260);
  const [mode, setMode] = useState<"adjusted" | "asking">("adjusted");
  const [active, setActive] = useState<number | null>(null); // index into points; -1 = your car
  const [showTable, setShowTable] = useState(false);

  const priceOf = (c: ScatterComparable) => (mode === "adjusted" ? c.adjusted_price_nzd : c.price_nzd);
  const kms = [yourKm, ...comparables.map((c) => c.mileage_km)];
  const prices = [yourPrice, ...comparables.map(priceOf), ...(mode === "adjusted" ? [low, high] : [])];
  const xr = niceRange(Math.min(...kms), Math.max(...kms));
  const yr = niceRange(Math.min(...prices), Math.max(...prices));
  const innerWidth = width - PAD.left - PAD.right;
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const sx = (km: number) => PAD.left + ((km - xr.low) / (xr.high - xr.low || 1)) * innerWidth;
  const sy = (price: number) => PAD.top + innerHeight - ((price - yr.low) / (yr.high - yr.low || 1)) * innerHeight;

  const points = comparables.map((c) => ({ ...c, x: sx(c.mileage_km), y: sy(priceOf(c)) }));
  const you = { x: sx(yourKm), y: sy(yourPrice) };
  const order = [...points.map((_, i) => i).sort((a, b) => points[a].x - points[b].x), -1];
  const current = active === null ? null : active === -1 ? null : points[active];

  function nearest(clientX: number, clientY: number) {
    const rect = wrapper.current?.getBoundingClientRect();
    if (!rect) return;
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    let best: number | null = null;
    let bestDistance = 28 * 28;
    const candidates = [...points.map((p, i) => ({ i, x: p.x, y: p.y })), { i: -1, x: you.x, y: you.y }];
    for (const candidate of candidates) {
      const distance = (candidate.x - px) ** 2 + (candidate.y - py) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = candidate.i;
      }
    }
    setActive(best);
  }

  const describe = (i: number) =>
    i === -1
      ? `Your car: ${yourYear}, ${yourKm.toLocaleString("en-NZ")} km, ${money(yourPrice)}`
      : `${points[i].title}${points[i].is_demo ? " (demo)" : ""}: ${points[i].mileage_km.toLocaleString("en-NZ")} km, asking ${money(points[i].price_nzd)}, adjusted ${money(points[i].adjusted_price_nzd)}`;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <LegendItem color={SERIES.yours} label="Your car" shape="diamond" />
          <LegendItem color={SERIES.market} label="Comparable listings" shape="dot" />
          {mode === "adjusted" && <LegendItem color={SERIES.third} label="Estimated range" shape="band" />}
        </div>
        <div role="radiogroup" aria-label="Price shown" className="inline-flex rounded-lg border border-white/10 p-0.5">
          {(["adjusted", "asking"] as const).map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={mode === value}
              onClick={() => setMode(value)}
              className={`min-h-8 rounded-md px-2.5 text-[11px] font-semibold ${mode === value ? "bg-white/10 text-white" : "text-slate-400 hover:text-white"}`}
            >
              {value === "adjusted" ? "Adjusted to your car" : "Asking prices"}
            </button>
          ))}
        </div>
      </div>
      <div
        ref={wrapper}
        className="relative rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60"
        tabIndex={0}
        role="img"
        aria-label={`Price against kilometres for ${comparables.length} comparable listings and your car. Use the arrow keys to step through them; Enter opens a listing.`}
        onPointerMove={(event) => nearest(event.clientX, event.clientY)}
        onPointerDown={(event) => nearest(event.clientX, event.clientY)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onClick={() => {
          if (active !== null && active >= 0) router.push(`/cars/${points[active].id}`);
        }}
        onKeyDown={(event) => {
          if (["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(event.key)) {
            event.preventDefault();
            const position = active === null ? -1 : order.indexOf(active);
            const delta = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : -1;
            setActive(order[(position + delta + order.length) % order.length]);
          }
          if (event.key === "Enter" && active !== null && active >= 0) router.push(`/cars/${points[active].id}`);
          if (event.key === "Escape") setActive(null);
        }}
        style={{ cursor: current ? "pointer" : "default" }}
      >
        <svg width={width} height={HEIGHT} className="block touch-pan-y" aria-hidden="true">
          {yr.ticks.map((tick) => (
            <g key={`y${tick}`}>
              <line x1={PAD.left} x2={width - PAD.right} y1={sy(tick)} y2={sy(tick)} stroke="#ffffff" strokeOpacity={0.06} />
              <text x={PAD.left - 6} y={sy(tick) + 3.5} textAnchor="end" className="fill-slate-500 text-[10px] tabular">
                {compactMoney(tick)}
              </text>
            </g>
          ))}
          {xr.ticks.map((tick) => (
            <text key={`x${tick}`} x={sx(tick)} y={HEIGHT - 16} textAnchor="middle" className="fill-slate-500 text-[10px] tabular">
              {compactKm(tick)}
            </text>
          ))}
          <text x={PAD.left + innerWidth / 2} y={HEIGHT - 2} textAnchor="middle" className="fill-slate-500 text-[10px]">
            Kilometres
          </text>
          <line x1={PAD.left} x2={width - PAD.right} y1={PAD.top + innerHeight} y2={PAD.top + innerHeight} stroke="#ffffff" strokeOpacity={0.16} />
          {mode === "adjusted" && (
            <g>
              <rect x={PAD.left} width={innerWidth} y={sy(high)} height={Math.max(1, sy(low) - sy(high))} fill={SERIES.third} fillOpacity={0.14} />
              <line x1={PAD.left} x2={width - PAD.right} y1={sy(mid)} y2={sy(mid)} stroke={SERIES.third} strokeOpacity={0.7} strokeDasharray="4 3" />
              <text x={width - PAD.right - 4} y={sy(high) - 4} textAnchor="end" className="fill-slate-400 text-[10px] tabular">
                Est. {compactMoney(low)}–{compactMoney(high)}
              </text>
            </g>
          )}
          {points.map((point, index) => (
            <circle
              key={point.id}
              cx={point.x}
              cy={point.y}
              r={active === index ? 7 : 5}
              fill={point.is_demo ? SURFACE : SERIES.market}
              stroke={point.is_demo ? SERIES.market : SURFACE}
              strokeWidth={2}
              opacity={active !== null && active !== index ? 0.6 : 1}
            />
          ))}
          <rect
            x={you.x - 6}
            y={you.y - 6}
            width={12}
            height={12}
            fill={SERIES.yours}
            stroke={active === -1 ? "#ffffff" : SURFACE}
            strokeWidth={2}
            transform={`rotate(45 ${you.x} ${you.y})`}
          />
          <text
            x={you.x + (you.x > width - 80 ? -12 : 12)}
            y={you.y + 4}
            textAnchor={you.x > width - 80 ? "end" : "start"}
            className="fill-slate-200 text-[11px] font-semibold"
          >
            You
          </text>
        </svg>
        {active !== null && (
          <Tooltip x={active === -1 ? you.x : points[active].x} y={Math.max(0, (active === -1 ? you.y : points[active].y) - 86)} width={width}>
            {active === -1 ? (
              <>
                <p className="font-semibold text-white tabular">{money(yourPrice)}</p>
                <p className="text-slate-300">
                  Your car · {yourYear} · {yourKm.toLocaleString("en-NZ")} km
                </p>
              </>
            ) : (
              <>
                <p className="font-semibold text-white tabular">{money(priceOf(points[active]))}</p>
                <p className="truncate text-slate-300">{points[active].title}</p>
                <p className="text-slate-400 tabular">
                  {points[active].mileage_km.toLocaleString("en-NZ")} km ·{" "}
                  {mode === "adjusted" ? `asking ${money(points[active].price_nzd)}` : `adjusted ${money(points[active].adjusted_price_nzd)}`}
                </p>
                {points[active].is_demo && <p className="font-bold text-amber-300">DEMO, not for sale</p>}
                <p className="mt-1 text-blue-300">Click or Enter to open</p>
              </>
            )}
          </Tooltip>
        )}
        <p className="sr-only" aria-live="polite">
          {active !== null ? describe(active) : ""}
        </p>
      </div>
      <p className="mt-1 text-xs leading-5 text-slate-500">
        {mode === "adjusted"
          ? "Adjusted prices move each comparable to your car's year and kilometres (~8% per model year, ~1.5% per 10,000 km). Hollow dots are demo listings."
          : "Raw asking prices of comparable active REVV listings. Asking prices aren't sale prices."}
      </p>
      <TableToggle open={showTable} onToggle={() => setShowTable((value) => !value)} />
      {showTable && (
        <DataTable
          caption="Comparable listings"
          head={["Listing", "Km", "Asking", "Adjusted"]}
          rows={[
            ["Your car", yourKm.toLocaleString("en-NZ"), money(yourPrice), "—"],
            ...comparables.map((c) => [
              `${c.title}${c.is_demo ? " (demo)" : ""}`,
              c.mileage_km.toLocaleString("en-NZ"),
              money(c.price_nzd),
              money(c.adjusted_price_nzd),
            ]),
          ]}
        />
      )}
    </div>
  );
}
