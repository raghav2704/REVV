/*
 * "REVV's read" on a result set: a one-line summary and plain-language trade-offs
 * between the leading listings. Computed on the server from the listings' own
 * price, year, kilometres and fit score; it makes no quality or value claims.
 */

type Props = {
  insights: { headline: string | null; tradeoffs: string[] };
};

export default function FinderInsights({ insights }: Props) {
  if (!insights.headline) return null;
  return (
    <section
      aria-labelledby="finder-insights-heading"
      className="revv-card mb-5 rounded-2xl border border-blue-400/20 p-5"
    >
      <p
        id="finder-insights-heading"
        className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-cyan-300"
      >
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-cyan-300" />
        REVV’s read on these results
      </p>
      <p className="mt-3 text-sm leading-7 text-slate-100">{insights.headline}</p>
      {insights.tradeoffs.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-white/10 pt-3">
          {insights.tradeoffs.map((line) => (
            <li key={line} className="flex gap-2 text-xs leading-6 text-slate-300">
              <span aria-hidden="true" className="text-blue-400">⇄</span>
              <span>{line}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] leading-5 text-slate-400">
        Based on each listing’s asking price, year, kilometres and fit score only.
      </p>
    </section>
  );
}
