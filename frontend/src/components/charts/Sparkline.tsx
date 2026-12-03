/* Tiny inline trend: daily views over the last 14 days. Not interactive by
   itself (the label carries the numbers); the listing's full chart is one click
   away via "Charts". Line colour is the views accent used across the dashboard. */
export default function Sparkline({ values, width = 84, height = 24 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const total = values.reduce((sum, v) => sum + v, 0);
  const peak = Math.max(...values);
  const step = (width - 4) / (values.length - 1);
  const y = (v: number) => height - 3 - (v / max) * (height - 6);
  const line = values.map((v, i) => `${i ? "L" : "M"}${(2 + i * step).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const lastX = 2 + (values.length - 1) * step;
  return (
    <svg
      width={width}
      height={height}
      role="img"
      aria-label={`Views over the last ${values.length} days: ${total} in total, peak ${peak} in a day, ${values[values.length - 1]} today`}
      className="inline-block align-middle"
    >
      <title>{`${total} views in ${values.length} days · peak ${peak}/day`}</title>
      <path d={`${line} L${lastX.toFixed(1)},${height - 3} L2,${height - 3} Z`} fill="#3d7bff" fillOpacity={0.12} />
      <path d={line} fill="none" stroke="#3d7bff" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lastX} cy={y(values[values.length - 1])} r={2.5} fill="#3d7bff" stroke="#0d1626" strokeWidth={1.5} />
    </svg>
  );
}
