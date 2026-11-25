"use client";

export type Interpretation = {
  interpreted: Record<string, unknown>;
  evidence: { phrase: string; field: string; value: unknown }[];
  suggestions: { exclude_makes?: string[]; exclude_fuels?: string[] };
  unsupported: { phrase: string; concept: string }[];
  notes: string[];
};

const FIELD_LABELS: Record<string, string> = {
  max_budget: "Maximum budget",
  min_budget: "Minimum budget",
  makes: "Manufacturer",
  models: "Model",
  body_type: "Body type",
  fuel_type: "Fuel",
  transmission: "Transmission",
  drivetrain: "Drivetrain",
  location: "Location",
  min_year: "Minimum year",
  max_mileage: "Maximum km",
  min_seats: "Minimum seats",
  priorities: "Priority",
};
const PRIORITY_LABELS: Record<string, string> = {
  sporty: "Performance",
  reliability: "Reliability",
  efficiency: "Fuel efficiency",
  family: "Family practicality",
  luxury: "Comfort / luxury",
  running_costs: "Running costs",
};

function display(field: string, value: unknown) {
  if (field === "priorities") return PRIORITY_LABELS[String(value)] ?? String(value);
  if (typeof value === "number" && field.endsWith("budget"))
    return `NZ$${value.toLocaleString("en-NZ")}`;
  if (typeof value === "number" && field === "max_mileage")
    return `${value.toLocaleString("en-NZ")} km`;
  return Array.isArray(value) ? value.join(", ") : String(value);
}

export default function InterpretationReview({
  data,
  onApply,
  onApplySuggestions,
  applied = false,
  compact = false,
}: {
  data: Interpretation;
  onApply?: () => void;
  onApplySuggestions?: () => void;
  applied?: boolean;
  compact?: boolean;
}) {
  const evidence = data.evidence ?? [];
  const unsupported = data.unsupported ?? [];
  const excludeMakes = data.suggestions?.exclude_makes ?? [];
  const excludeFuels = data.suggestions?.exclude_fuels ?? [];
  const mandatory = (data.interpreted?.mandatory as string[] | undefined) ?? [];
  // The first note is the generic "only supported phrases" disclaimer.
  const notes = (data.notes ?? []).filter(
    (note) =>
      !note.startsWith("Only supported phrases") &&
      !note.startsWith("Filled-in form selections") &&
      !note.startsWith("You mentioned not wanting") &&
      !note.startsWith("Not used for matching"),
  );
  const nothing =
    !evidence.length && !unsupported.length && !excludeMakes.length && !excludeFuels.length;
  return (
    <div
      className={`rounded-xl border border-blue-300/20 bg-[#0b1729] text-xs leading-5 ${compact ? "p-3" : "p-4"}`}
      aria-live="polite"
    >
      <p className="font-semibold text-slate-200">What we understood</p>
      {nothing ? (
        <p className="mt-2 text-slate-400">
          No supported vehicle details were recognised. Try phrases like “SUV”,
          “hybrid”, “under $30k”, “2019 or newer” or “7 seats”, or use the
          filters below.
        </p>
      ) : (
        <>
          {evidence.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2" aria-label="Interpreted preferences">
              {evidence.map((item) => (
                <li
                  key={`${item.field}-${String(item.value)}`}
                  className="rounded-lg border border-blue-400/30 bg-blue-500/10 px-2.5 py-1.5 text-blue-100"
                >
                  <span className="text-slate-400">“{item.phrase}” → </span>
                  {FIELD_LABELS[item.field] ?? item.field}:{" "}
                  <strong className="font-semibold">{display(item.field, item.value)}</strong>
                  {item.field === "min_seats" && mandatory.includes("min_seats") && (
                    <span className="ml-1 text-amber-200">(must have)</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {(excludeMakes.length > 0 || excludeFuels.length > 0) && (
            <div className="mt-3 rounded-lg border border-amber-300/25 bg-amber-400/5 p-3 text-amber-100">
              <p>
                You said you don’t want{" "}
                <strong>{[...excludeMakes, ...excludeFuels].join(", ")}</strong>.
                Exclusions are hard rules, so they aren’t applied until you
                confirm.
              </p>
              {onApplySuggestions && (
                <button
                  type="button"
                  onClick={onApplySuggestions}
                  className="mt-2 min-h-10 rounded-lg border border-amber-300/40 px-3 font-semibold text-amber-100 hover:bg-amber-400/10"
                >
                  Exclude {[...excludeMakes, ...excludeFuels].join(" and ")}
                </button>
              )}
            </div>
          )}
          {unsupported.length > 0 && (
            <p className="mt-3 text-slate-400">
              <span className="font-semibold text-slate-300">Not used for matching: </span>
              {[...new Set(unsupported.map((item) => item.concept))].join(", ")}.
              Listings don’t record these as searchable details, so check them on
              each listing.
            </p>
          )}
        </>
      )}
      {notes.map((note) => (
        <p key={note} className="mt-2 text-slate-400">
          {note}
        </p>
      ))}
      {onApply && evidence.length > 0 && (
        <button
          type="button"
          onClick={onApply}
          disabled={applied}
          className="mt-3 min-h-10 w-full rounded-lg bg-blue-600/80 px-3 font-semibold text-white hover:bg-blue-500 disabled:bg-transparent disabled:text-emerald-300"
        >
          {applied ? "✓ Applied to your filters" : "Use these as filters"}
        </button>
      )}
    </div>
  );
}
