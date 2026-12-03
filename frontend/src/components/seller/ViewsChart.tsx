"use client";

import { useId, useMemo, useRef, useState } from "react";
import { DataTable, LegendItem, SURFACE, TableToggle, Tooltip, niceMax, useElementWidth } from "@/components/charts/chartKit";

export type ViewPoint = { date: string; views: number };
export type PriceMarker = { date: string; old_price_nzd: number; new_price_nzd: number };

const HEIGHT = 220;
const BRUSH_HEIGHT = 46;
const PAD = { top: 16, right: 12, bottom: 28, left: 34 };
const LINE = "#3d7bff"; // REVV accent; validated ≥3:1 against the dark card surface
const MARKER = "#d95926"; // "your listing" orange: a price change is the seller's own action
const MIN_SPAN = 3;

function dayLabel(iso: string, withWeekday = false) {
  const date = new Date(`${iso}T00:00:00`);
  return date.toLocaleDateString("en-NZ", { ...(withWeekday ? { weekday: "short" } : {}), day: "numeric", month: "short" });
}

const money = (value: number) => `$${value.toLocaleString("en-NZ")}`;

type Range = { start: number; end: number };

/* Views per day with a crosshair tooltip, arrow-key reading, a range brush
   (drag on the overview strip, or focus a handle and use the arrow keys) to
   zoom, optional price-change markers, and a table view. SVG, no library. */
export default function ViewsChart({
  series,
  markers = [],
  label = "Listing views per day",
}: {
  series: ViewPoint[];
  markers?: PriceMarker[];
  label?: string;
}) {
  const [wrapper, width] = useElementWidth<HTMLDivElement>(640, 280);
  const brushRef = useRef<SVGSVGElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const [rangeState, setRange] = useState<Range | null>(null);
  const drag = useRef<{ mode: "start" | "end" | "pan" | "new"; anchor: number; origin: Range } | null>(null);
  const gradientId = useId().replace(/:/g, "");

  const last = series.length - 1;
  // A zoom left over from a longer series is ignored rather than reset in an effect.
  const range: Range =
    rangeState && rangeState.end <= last && rangeState.end - rangeState.start >= MIN_SPAN - 1
      ? rangeState
      : { start: 0, end: Math.max(0, last) };
  const zoomed = range.start > 0 || range.end < last;
  const brushable = series.length > 14;
  const visible = useMemo(() => series.slice(range.start, range.end + 1), [series, range.start, range.end]);
  const markersByDate = useMemo(() => {
    const map = new Map<string, PriceMarker[]>();
    for (const marker of markers) map.set(marker.date, [...(map.get(marker.date) ?? []), marker]);
    return map;
  }, [markers]);

  if (series.length === 0) return null;

  const innerWidth = width - PAD.left - PAD.right;
  const innerHeight = HEIGHT - PAD.top - PAD.bottom;
  const maxValue = niceMax(Math.max(0, ...visible.map((p) => p.views)));
  const step = visible.length > 1 ? innerWidth / (visible.length - 1) : 0;
  const points = visible.map((point, index) => ({
    ...point,
    x: PAD.left + index * step,
    y: PAD.top + innerHeight - (point.views / maxValue) * innerHeight,
  }));
  const total = visible.reduce((sum, p) => sum + p.views, 0);
  const line = points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const baseline = PAD.top + innerHeight;
  const area = `${line} L${points[points.length - 1].x.toFixed(1)},${baseline} L${points[0].x.toFixed(1)},${baseline} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxValue * t));
  const labelEvery = Math.ceil(visible.length / Math.max(2, Math.floor(innerWidth / 72)));
  const current = active === null ? null : (points[active] ?? null);
  const currentMarkers = current ? (markersByDate.get(current.date) ?? []) : [];

  function pick(clientX: number) {
    const rect = wrapper.current?.getBoundingClientRect();
    if (!rect || points.length === 0) return;
    const x = clientX - rect.left;
    setActive(Math.min(points.length - 1, Math.max(0, Math.round((x - PAD.left) / (step || 1)))));
  }

  // ---- brush: the overview strip always shows the whole series
  const brushStep = last > 0 ? innerWidth / last : 0;
  const brushX = (index: number) => PAD.left + index * brushStep;
  const brushMax = niceMax(Math.max(0, ...series.map((p) => p.views)));
  const brushLine = series
    .map((p, i) => `${i ? "L" : "M"}${brushX(i).toFixed(1)},${(BRUSH_HEIGHT - 6 - (p.views / brushMax) * (BRUSH_HEIGHT - 12)).toFixed(1)}`)
    .join(" ");

  function indexAt(clientX: number) {
    const rect = brushRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return Math.min(last, Math.max(0, Math.round((clientX - rect.left - PAD.left) / (brushStep || 1))));
  }

  function setClamped(next: Range) {
    let { start, end } = next;
    if (end - start < MIN_SPAN - 1) {
      if (start + MIN_SPAN - 1 <= last) end = start + MIN_SPAN - 1;
      else start = end - MIN_SPAN + 1;
    }
    setRange({ start: Math.max(0, start), end: Math.min(last, end) });
    setActive(null);
  }

  function onBrushDown(event: React.PointerEvent<SVGSVGElement>) {
    const index = indexAt(event.clientX);
    const near = (target: number) => Math.abs(brushX(index) - brushX(target)) <= 12;
    const mode = near(range.start) ? "start" : near(range.end) ? "end" : zoomed && index > range.start && index < range.end ? "pan" : "new";
    drag.current = { mode, anchor: index, origin: range };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onBrushMove(event: React.PointerEvent<SVGSVGElement>) {
    const state = drag.current;
    if (!state) return;
    const index = indexAt(event.clientX);
    const { origin } = state;
    if (state.mode === "start") setClamped({ start: Math.min(index, origin.end - MIN_SPAN + 1), end: origin.end });
    else if (state.mode === "end") setClamped({ start: origin.start, end: Math.max(index, origin.start + MIN_SPAN - 1) });
    else if (state.mode === "pan") {
      const span = origin.end - origin.start;
      const start = Math.min(last - span, Math.max(0, origin.start + index - state.anchor));
      setClamped({ start, end: start + span });
    } else if (index !== state.anchor) {
      setClamped({ start: Math.min(index, state.anchor), end: Math.max(index, state.anchor) });
    }
  }

  function handleKeys(which: "start" | "end", event: React.KeyboardEvent) {
    const deltas: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -7, PageUp: 7 };
    const delta = deltas[event.key];
    if (delta === undefined && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const amount = (delta ?? 0) * (event.shiftKey ? 7 : 1);
    if (which === "start") {
      const start = event.key === "Home" ? 0 : Math.min(range.end - MIN_SPAN + 1, Math.max(0, range.start + amount));
      setClamped({ start, end: range.end });
    } else {
      const end = event.key === "End" ? last : Math.max(range.start + MIN_SPAN - 1, Math.min(last, range.end + amount));
      setClamped({ start: range.start, end });
    }
  }

  const handle = (which: "start" | "end") => {
    const index = range[which];
    return (
      <g
        role="slider"
        tabIndex={0}
        aria-label={which === "start" ? "Zoom start date" : "Zoom end date"}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={dayLabel(series[index].date, true)}
        onKeyDown={(event) => handleKeys(which, event)}
        className="group cursor-ew-resize outline-none"
      >
        <rect x={brushX(index) - 12} y={0} width={24} height={BRUSH_HEIGHT} fill="transparent" />
        <rect
          x={brushX(index) - 3}
          y={10}
          width={6}
          height={BRUSH_HEIGHT - 20}
          rx={3}
          fill="#e2e8f0"
          className="stroke-transparent group-focus-visible:stroke-blue-400"
          strokeWidth={3}
        />
      </g>
    );
  };

  return (
    <div>
      <div
        ref={wrapper}
        className="relative rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-blue-400/60"
        tabIndex={0}
        role="img"
        aria-label={`${label}, ${dayLabel(visible[0].date)} to ${dayLabel(visible[visible.length - 1].date)}, ${total} views in total. Use the arrow keys to read each day.`}
        onPointerMove={(event) => pick(event.clientX)}
        onPointerDown={(event) => pick(event.clientX)}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            const delta = event.key === "ArrowLeft" ? -1 : 1;
            setActive((value) => Math.min(points.length - 1, Math.max(0, value === null ? points.length - 1 : value + delta)));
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
            (index % labelEvery === 0 && points.length - 1 - index >= labelEvery / 2) || index === points.length - 1 ? (
              <text
                key={point.date}
                x={point.x}
                y={HEIGHT - 8}
                textAnchor={index === 0 ? "start" : index === points.length - 1 ? "end" : "middle"}
                className="fill-slate-500 text-[10px]"
              >
                {range.end === last && index === points.length - 1 ? "Today" : dayLabel(point.date)}
              </text>
            ) : null
          )}
          <path d={area} fill={`url(#${gradientId})`} />
          <path d={line} fill="none" stroke={LINE} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {points.map((point) =>
            markersByDate.has(point.date) ? (
              <g key={`m-${point.date}`}>
                <line x1={point.x} x2={point.x} y1={PAD.top} y2={baseline} stroke={MARKER} strokeOpacity={0.7} strokeDasharray="2 3" />
                <rect
                  x={point.x - 4}
                  y={PAD.top - 4}
                  width={8}
                  height={8}
                  fill={MARKER}
                  stroke={SURFACE}
                  strokeWidth={2}
                  transform={`rotate(45 ${point.x} ${PAD.top})`}
                />
              </g>
            ) : null
          )}
          {current && (
            <g>
              <line x1={current.x} x2={current.x} y1={PAD.top} y2={baseline} stroke="#ffffff" strokeOpacity={0.25} strokeDasharray="3 3" />
              <circle cx={current.x} cy={current.y} r={5} fill={LINE} stroke={SURFACE} strokeWidth={2} />
            </g>
          )}
        </svg>

        {current && (
          <Tooltip x={current.x} y={4} width={width}>
            <p className="font-semibold text-white tabular">
              {current.views.toLocaleString("en-NZ")} view{current.views === 1 ? "" : "s"}
            </p>
            <p className="text-slate-400">{dayLabel(current.date, true)}</p>
            {currentMarkers.map((marker, index) => (
              <p key={index} className="mt-1 text-slate-300">
                Price {money(marker.old_price_nzd)} → {money(marker.new_price_nzd)}
              </p>
            ))}
          </Tooltip>
        )}

        {total === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center pb-6">
            <p className="rounded-full border border-white/10 bg-[#0b1322]/90 px-4 py-2 text-xs text-slate-400">No views in this period yet</p>
          </div>
        )}
        <p className="sr-only" aria-live="polite">
          {current
            ? `${dayLabel(current.date, true)}: ${current.views} views${
                currentMarkers.length ? `, price changed to ${money(currentMarkers[currentMarkers.length - 1].new_price_nzd)}` : ""
              }`
            : ""}
        </p>
      </div>

      {brushable && (
        <svg
          ref={brushRef}
          width={width}
          height={BRUSH_HEIGHT}
          className="mt-1 block touch-none select-none"
          onPointerDown={onBrushDown}
          onPointerMove={onBrushMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          role="group"
          aria-label="Zoom. Drag across this strip to choose dates, or focus a handle and use the arrow keys (Shift moves a week)."
        >
          <rect x={PAD.left} y={4} width={innerWidth} height={BRUSH_HEIGHT - 8} rx={6} fill="#ffffff" fillOpacity={0.025} />
          <path d={brushLine} fill="none" stroke={LINE} strokeOpacity={0.55} strokeWidth={1.5} />
          {zoomed && (
            <>
              <rect x={PAD.left} y={4} width={Math.max(0, brushX(range.start) - PAD.left)} height={BRUSH_HEIGHT - 8} fill={SURFACE} fillOpacity={0.7} />
              <rect
                x={brushX(range.end)}
                y={4}
                width={Math.max(0, PAD.left + innerWidth - brushX(range.end))}
                height={BRUSH_HEIGHT - 8}
                fill={SURFACE}
                fillOpacity={0.7}
              />
            </>
          )}
          <rect
            x={brushX(range.start)}
            y={4}
            width={Math.max(2, brushX(range.end) - brushX(range.start))}
            height={BRUSH_HEIGHT - 8}
            rx={4}
            fill={LINE}
            fillOpacity={zoomed ? 0.12 : 0.04}
            stroke={LINE}
            strokeOpacity={zoomed ? 0.7 : 0.25}
            className={zoomed ? "cursor-grab" : "cursor-crosshair"}
          />
          {handle("start")}
          {handle("end")}
        </svg>
      )}

      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
        <TableToggle open={showTable} onToggle={() => setShowTable((value) => !value)} />
        {zoomed ? (
          <>
            <span className="text-xs text-slate-400 tabular">
              {dayLabel(series[range.start].date)} – {dayLabel(series[range.end].date)}
            </span>
            <button type="button" onClick={() => setRange(null)} className="min-h-9 text-xs font-semibold text-blue-300 hover:text-white">
              Reset zoom
            </button>
          </>
        ) : (
          brushable && <span className="text-xs text-slate-500">Drag across the strip to zoom</span>
        )}
        {markers.length > 0 && <LegendItem color={MARKER} label="Price change" shape="diamond" />}
      </div>
      {showTable && (
        <DataTable
          caption={label}
          head={["Date", "Views", ...(markers.length ? ["Price change"] : [])]}
          rows={[...visible].reverse().map((point) => [
            dayLabel(point.date, true),
            point.views,
            ...(markers.length
              ? [(markersByDate.get(point.date) ?? []).map((m) => `${money(m.old_price_nzd)} → ${money(m.new_price_nzd)}`).join("; ") || "—"]
              : []),
          ])}
        />
      )}
    </div>
  );
}
