"use client";

import { useId, useState } from "react";

const money = (value: number) =>
  new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", maximumFractionDigits: 0 }).format(value);

/** Standard amortised repayment. Purely arithmetic: no rates or lenders are assumed. */
export function repayment(principal: number, annualRatePercent: number, months: number) {
  if (principal <= 0 || months <= 0) return 0;
  const monthly = annualRatePercent / 100 / 12;
  if (monthly === 0) return principal / months;
  return (principal * monthly) / (1 - Math.pow(1 + monthly, -months));
}

export default function RepaymentEstimate({ price }: { price: number }) {
  const id = useId();
  const [deposit, setDeposit] = useState("");
  const [rate, setRate] = useState("");
  const [months, setMonths] = useState(60);
  const depositValue = Math.min(price, Math.max(0, Number(deposit) || 0));
  const rateValue = Number(rate);
  const ready = rate !== "" && Number.isFinite(rateValue) && rateValue >= 0 && rateValue <= 40;
  const monthly = ready ? repayment(price - depositValue, rateValue, months) : 0;
  const weekly = (monthly * 12) / 52;
  const field = "mt-1.5 w-full rounded-lg border border-white/10 bg-[#0b1423] px-3 py-2.5 text-sm text-white outline-none focus:border-blue-400";

  return (
    <details className="group mt-5 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between text-sm font-semibold text-slate-100">
        Estimate repayments
        <span aria-hidden="true" className="text-slate-400 transition group-open:rotate-45">+</span>
      </summary>
      <div className="mt-4 grid grid-cols-2 gap-3 text-xs text-slate-400">
        <label htmlFor={`${id}-deposit`}>
          Deposit (NZD)
          <input id={`${id}-deposit`} type="number" min="0" max={price} step="100" inputMode="numeric"
            value={deposit} onChange={(e) => setDeposit(e.target.value)} placeholder="0" className={field} />
        </label>
        <label htmlFor={`${id}-rate`}>
          Interest rate (% p.a.)
          <input id={`${id}-rate`} type="number" min="0" max="40" step="0.1" inputMode="decimal"
            value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Your rate" className={field} />
        </label>
        <label htmlFor={`${id}-term`} className="col-span-2">
          Term
          <select id={`${id}-term`} value={months} onChange={(e) => setMonths(Number(e.target.value))} className={field}>
            {[24, 36, 48, 60, 72, 84].map((m) => <option key={m} value={m}>{m / 12} years</option>)}
          </select>
        </label>
      </div>
      <div className="mt-4 rounded-xl bg-[#0b1423] p-4" aria-live="polite">
        {ready ? (
          <>
            <p className="text-xs text-slate-400">Estimated repayment</p>
            <p className="revv-price tabular mt-1 text-2xl font-semibold">{money(weekly)}<span className="text-sm text-slate-400"> / week</span></p>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              {money(monthly)} / month · borrowing {money(price - depositValue)} · total {money(monthly * months + depositValue)}
            </p>
          </>
        ) : (
          <p className="text-xs leading-5 text-slate-400">Enter the interest rate you’ve been offered to see an estimate.</p>
        )}
      </div>
      <p className="mt-3 text-[10px] leading-4 text-slate-500">
        Estimate only, before fees. Not a finance offer or financial advice. REVV doesn’t arrange finance;
        check the actual cost with your lender.
      </p>
    </details>
  );
}
