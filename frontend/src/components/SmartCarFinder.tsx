"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import VehicleComparison from "./VehicleComparison";
import InterpretationReview, {
  type Interpretation,
} from "./InterpretationReview";
import CarAdvisor from "./CarAdvisor";
import FinderInsights from "./FinderInsights";
import RevvCarMark from "@/components/RevvCarMark";
import RecommendationCard, {
  money,
  type RecommendationMatch as Match,
} from "./RecommendationCard";

type Make = { id: number; name: string };
type Model = { id: number; name: string; make_id: number };
type Personal =
  | "sporty"
  | "reliability"
  | "efficiency"
  | "family"
  | "luxury"
  | "running_costs";
type Filter =
  | "makes"
  | "models"
  | "body_type"
  | "min_year"
  | "max_mileage"
  | "fuel_type"
  | "transmission"
  | "drivetrain"
  | "location"
  | "min_seats";
type Insights = {
  headline: string | null;
  highlights: Record<string, string[]>;
  tradeoffs: string[];
};
type FollowUpChange = { field: string; label: string };
type Snapshot = {
  maximum: string;
  minimum: string;
  near: boolean;
  excludedMakes: string[];
  excludedFuels: string[];
  filters: Record<string, string>;
  selectedMakes: string[];
  selectedModels: string[];
  mandatory: Filter[];
  priorities: Partial<Record<Personal, number>>;
  text: string;
};
const CHOICE_FIELDS = [
  "body_type",
  "fuel_type",
  "transmission",
  "drivetrain",
  "location",
  "min_year",
  "max_mileage",
  "min_seats",
] as const;
type Result = {
  provider: "rules";
  insights?: Insights;
  matches: Match[];
  near_matches: Match[];
  notes: string[];
  interpreted: Record<string, unknown>;
  evidence: Interpretation["evidence"];
  suggestions: Interpretation["suggestions"];
  unsupported: Interpretation["unsupported"];
  preferences: Record<string, unknown>;
  candidates_considered: number;
  empty_message: string | null;
  summary: { within_budget: number; over_budget: number };
  relaxation_options: {
    field: Filter | "include_near_matches";
    label: string;
    action: "soften" | "near" | "edit_text";
  }[];
};
const PERSONAL: {
  key: Personal;
  label: string;
  detail: string;
  icon: string;
}[] = [
  {
    key: "sporty",
    label: "Sporty / performance",
    detail: "Verified performance data needed",
    icon: "↗",
  },
  {
    key: "reliability",
    label: "Reliability",
    detail: "Verified reliability data needed",
    icon: "◇",
  },
  {
    key: "efficiency",
    label: "Fuel efficiency",
    detail: "Consumption figures needed",
    icon: "◌",
  },
  {
    key: "family",
    label: "Family practicality",
    detail: "Uses listed seating; space unverified",
    icon: "⊞",
  },
  {
    key: "luxury",
    label: "Comfort / luxury",
    detail: "Verified equipment data needed",
    icon: "✧",
  },
  {
    key: "running_costs",
    label: "Low running costs",
    detail: "Ownership-cost data needed",
    icon: "$",
  },
];
const OPTIONS: Record<string, string[]> = {
  body_type: [
    "Sedan",
    "SUV",
    "Hatchback",
    "Coupe",
    "Wagon",
    "Ute",
    "Van",
    "Convertible",
    "People Mover",
    "Other",
  ],
  fuel_type: [
    "Petrol",
    "Diesel",
    "Hybrid",
    "Plug-in Hybrid",
    "Electric",
    "Other",
  ],
  transmission: ["Automatic", "Manual", "CVT", "Other"],
  drivetrain: ["FWD", "RWD", "AWD", "4WD", "Other"],
};
const LOCATIONS = [
  "Auckland",
  "Wellington",
  "Christchurch",
  "Hamilton",
  "Tauranga",
  "Dunedin",
  "Queenstown",
  "Nelson",
  "Napier",
  "Palmerston North",
  "New Plymouth",
  "Whangarei",
  "Invercargill",
];
const input =
  "w-full rounded-xl border border-[#31445f] bg-[#0b1729] px-3.5 py-3 text-sm text-white outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-400/20 disabled:opacity-50";
const label = "mb-2 block text-xs font-semibold tracking-wide text-slate-300";
const FILTER_NAMES: Record<Filter, string> = {
  makes: "Manufacturer",
  models: "Model",
  body_type: "Body type",
  min_year: "Minimum year",
  max_mileage: "Maximum kilometres",
  fuel_type: "Fuel type",
  transmission: "Transmission",
  drivetrain: "Drivetrain",
  location: "Location",
  min_seats: "Minimum seats",
};

function scrollToFinderSection(element: HTMLElement | null) {
  if (!element) return;
  const height =
    document.querySelector("body > header")?.getBoundingClientRect().height ??
    80;
  element.style.scrollMarginTop = `${height + 24}px`;
  element.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
    block: "start",
  });
}

const list = (value?: string) => (value ? value.split(",").map((v) => v.trim()).filter(Boolean).slice(0, 12) : []);
const pairs = (value?: string) =>
  Object.fromEntries(
    list(value)
      .map((item) => item.split(":"))
      .filter(([, n]) => ["1", "2", "3"].includes(n))
      .map(([key, n]) => [key, Number(n)]),
  );
const QUERY_FILTERS: Record<string, string> = {
  body: "body_type", fuel: "fuel_type", trans: "transmission", drive: "drivetrain",
  loc: "location", year: "min_year", km: "max_mileage", seats: "min_seats",
};

export default function SmartCarFinder({ initial = {} }: { initial?: Record<string, string> }) {
  const [maximum, setMaximum] = useState(initial.max ?? "");
  const [minimum, setMinimum] = useState(initial.min ?? "");
  const [near, setNear] = useState(initial.near === "1");
  const [excludeDemo, setExcludeDemo] = useState(initial.nodemo === "1");
  const [excludedMakes, setExcludedMakes] = useState<string[]>(list(initial.xmk));
  const [excludedFuels, setExcludedFuels] = useState<string[]>(list(initial.xfuel));
  const [sortBy, setSortBy] = useState(initial.sort ?? "match");
  const [importance, setImportance] = useState<Record<string, number>>(pairs(initial.imp));
  const [compared, setCompared] = useState<Match[]>([]);
  function toggleCompare(match: Match) {
    setCompared((old) =>
      old.some((item) => item.vehicle.id === match.vehicle.id)
        ? old.filter((item) => item.vehicle.id !== match.vehicle.id)
        : old.length < 3
          ? [...old, match]
          : old,
    );
  }
  const [text, setText] = useState("");
  const [makes, setMakes] = useState<Make[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [selectedMakes, setSelectedMakes] = useState<string[]>(list(initial.mk));
  const [selectedModels, setSelectedModels] = useState<string[]>(list(initial.md));
  const [catalogError, setCatalogError] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(QUERY_FILTERS)
        .filter(([key]) => initial[key])
        .map(([key, field]) => [field, initial[key]]),
    ),
  );
  const [mandatory, setMandatory] = useState<Filter[]>(
    list(initial.must).filter((key): key is Filter => key in FILTER_NAMES),
  );
  const [priorities, setPriorities] = useState<
    Partial<Record<Personal, number>>
  >(pairs(initial.pr));
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [changed, setChanged] = useState(false);
  const [preview, setPreview] = useState<Interpretation | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [applied, setApplied] = useState(false);
  const [refineOpen, setRefineOpen] = useState(false);
  const [refined, setRefined] = useState("");
  const [searchTick, setSearchTick] = useState(0);
  const [followText, setFollowText] = useState("");
  const [following, setFollowing] = useState(false);
  const [followResult, setFollowResult] = useState<{
    changes: FollowUpChange[];
    notes: string[];
    error?: string;
  } | null>(null);
  const undoState = useRef<Snapshot | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  // Opening a shared link runs its search once.
  const sharedSearch = useRef(Boolean(initial.max));
  useEffect(() => {
    // Cleared only once results arrive, so a dev-mode remount (which aborts the
    // first request) still completes the shared search.
    if (sharedSearch.current) form.current?.requestSubmit();
  }, []);
  // Refine actions update the visible controls, then re-run the same search.
  useEffect(() => {
    if (searchTick) form.current?.requestSubmit();
  }, [searchTick]);
  const controller = useRef<AbortController | null>(null);
  const results = useRef<HTMLElement>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/v1/vehicle-makes", { signal: abort.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        return response.json() as Promise<Make[]>;
      })
      .then(setMakes)
      .catch(() => {
        if (!abort.signal.aborted)
          setCatalogError(
            "Manufacturer choices are unavailable. You can still describe your preferred make in the text box.",
          );
      });
    return () => {
      abort.abort();
      controller.current?.abort();
    };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    const chosen = makes.filter((make) => selectedMakes.includes(make.name));
    Promise.all(
      chosen.map(async (make) => {
        const response = await fetch(
          `/api/v1/vehicle-makes/${make.id}/models`,
          { signal: abort.signal },
        );
        if (!response.ok) throw new Error();
        return response.json() as Promise<Model[]>;
      }),
    )
      .then((values) => setModels(values.flat()))
      .catch(() => {
        if (!abort.signal.aborted)
          setCatalogError(
            "Model choices are unavailable. Other filters still work.",
          );
      });
    return () => abort.abort();
  }, [makes, selectedMakes]);
  const dirty = () => {
    if (result) setChanged(true);
    setRefined("");
  };
  function required(key: Filter, available: boolean) {
    return (
      <label className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
        <input
          type="checkbox"
          className="accent-blue-500"
          disabled={!available}
          checked={mandatory.includes(key)}
          onChange={(event) => {
            dirty();
            setMandatory((old) =>
              event.target.checked
                ? [...old, key]
                : old.filter((item) => item !== key),
            );
          }}
        />
        Must have · {FILTER_NAMES[key].toLowerCase()}
      </label>
    );
  }
  async function previewText() {
    if (!text.trim()) return;
    setPreviewing(true);
    setError("");
    try {
      const response = await fetch("/api/v1/recommendations/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(
          response.status === 429
            ? "Too many checks. Please wait a minute and try again."
            : "We couldn’t read that description. Please shorten it or use the filters.",
        );
      setPreview(data as Interpretation);
      setApplied(false);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Please try again.",
      );
    } finally {
      setPreviewing(false);
    }
  }
  // Copies interpreted text into the explicit controls, where it can be edited.
  function applyInterpretation(data: Interpretation) {
    const values = data.interpreted;
    dirty();
    if (typeof values.max_budget === "number")
      setMaximum(String(values.max_budget));
    if (typeof values.min_budget === "number")
      setMinimum(String(values.min_budget));
    const blocked = new Set(excludedMakes.map((make) => make.toLowerCase()));
    if (Array.isArray(values.makes))
      setSelectedMakes((old) => [
        ...new Set([
          ...old,
          ...(values.makes as string[]).filter(
            (make) => !blocked.has(make.toLowerCase()),
          ),
        ]),
      ].slice(0, 12));
    if (Array.isArray(values.models))
      setSelectedModels((old) =>
        [...new Set([...old, ...(values.models as string[])])].slice(0, 12),
      );
    const next: Record<string, string> = {};
    for (const key of [
      "body_type",
      "fuel_type",
      "transmission",
      "drivetrain",
      "location",
      "min_year",
      "max_mileage",
      "min_seats",
    ])
      if (values[key] !== undefined && values[key] !== null)
        next[key] = String(values[key]);
    if (next.fuel_type && excludedFuels.includes(next.fuel_type))
      delete next.fuel_type;
    setFilters((old) => ({ ...old, ...next }));
    if (Array.isArray(values.mandatory))
      setMandatory((old) => [
        ...new Set([...old, ...(values.mandatory as Filter[])]),
      ]);
    if (values.priorities && typeof values.priorities === "object")
      setPriorities((old) => ({
        ...(values.priorities as Partial<Record<Personal, number>>),
        ...old,
      }));
    setText("");
    setPreview(null);
    setApplied(true);
    setRefineOpen(true);
  }
  function applySuggestions(suggestions: Interpretation["suggestions"]) {
    dirty();
    const makesOut = suggestions.exclude_makes ?? [];
    const fuelsOut = suggestions.exclude_fuels ?? [];
    setExcludedMakes((old) => [...new Set([...old, ...makesOut])].slice(0, 12));
    setSelectedMakes((old) => old.filter((make) => !makesOut.includes(make)));
    setExcludedFuels((old) => [...new Set([...old, ...fuelsOut])]);
    if (filters.fuel_type && fuelsOut.includes(filters.fuel_type))
      choose("fuel_type", "");
  }
  // Mirror the search into the address bar so it can be bookmarked or shared.
  function shareState() {
    const query = new URLSearchParams();
    const set = (key: string, value: string | false | undefined) => {
      if (value) query.set(key, value);
    };
    set("max", maximum);
    set("min", minimum);
    // The free-text description is deliberately never put in the URL.
    set("near", near && "1");
    set("nodemo", excludeDemo && "1");
    set("xmk", excludedMakes.join(","));
    set("xfuel", excludedFuels.join(","));
    set("sort", sortBy !== "match" && sortBy);
    set("mk", selectedMakes.join(","));
    set("md", selectedModels.join(","));
    for (const [key, field] of Object.entries(QUERY_FILTERS)) set(key, filters[field]);
    set("must", mandatory.join(","));
    set("pr", Object.entries(priorities).map(([k, v]) => `${k}:${v}`).join(","));
    set("imp", Object.entries(importance).filter(([, v]) => v !== 2).map(([k, v]) => `${k}:${v}`).join(","));
    window.history.replaceState(null, "", `${window.location.pathname}${query.size ? `?${query}` : ""}`);
  }
  async function saveSearch() {
    const query = window.location.search.replace(/^\?/, "");
    const name = [filters.body_type, filters.fuel_type, maximum && `under ${money(Number(maximum))}`]
      .filter(Boolean).join(" · ") || "My REVV search";
    try {
      const response = await fetch("/api/v1/saved-searches", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.slice(0, 80), query }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401) setRefined("Log in to save searches and see new matches later.");
      else if (!response.ok) setRefined(typeof data.detail === "string" ? data.detail : "This search couldn’t be saved.");
      else setRefined(`Saved as “${name}”. Find it under Saved searches.`);
    } catch {
      setRefined("This search couldn’t be saved.");
    }
  }
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setRefined("Link copied. Anyone with it will see this search.");
    } catch {
      setRefined("Copy the address bar to share this search.");
    }
  }
  function median(values: number[]) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  }
  function refine(kind: "cheaper" | "newer" | "lower_km" | "wider") {
    if (!result) return;
    const shown = [...result.matches, ...result.near_matches].map((m) => m.vehicle);
    const currentMax = Number(result.preferences.max_budget) || Number(maximum) || 0;
    if (kind === "cheaper") {
      const next = Math.max(1000, Math.round((currentMax * 0.85) / 500) * 500);
      setMaximum(String(next));
      if (minimum && Number(minimum) > next) setMinimum("");
      setRefined(`Maximum budget lowered to ${money(next)}. Your filters were updated, so you can see or undo the change.`);
    } else if (kind === "newer") {
      const base = Number(filters.min_year) || median(shown.map((car) => car.year));
      const next = Math.min(new Date().getFullYear(), base + 1);
      setFilters((old) => ({ ...old, min_year: String(next) }));
      setRefined(`Preferring ${next} or newer. Your filters were updated, so you can see or undo the change.`);
    } else if (kind === "lower_km") {
      const base = Number(filters.max_mileage) || median(shown.map((car) => car.mileage_km));
      const next = Math.max(5000, Math.round((base * 0.75) / 1000) * 1000);
      setFilters((old) => ({ ...old, max_mileage: String(next) }));
      setRefined(`Preferring under ${next.toLocaleString("en-NZ")} km. Your filters were updated, so you can see or undo the change.`);
    } else {
      setNear(true);
      setMandatory([]);
      setRefined("Showing near matches up to 10% over budget, with all filters as preferences. Your filters were updated, so you can see or undo the change.");
    }
    setSearchTick((tick) => tick + 1);
  }
  function similarTo(match: Match) {
    const car = match.vehicle;
    const next = Math.round((car.price_nzd * 1.15) / 500) * 500;
    setMaximum(String(next));
    setMinimum("");
    setSelectedMakes([]);
    setSelectedModels([]);
    setMandatory([]);
    setFilters((old) => ({
      ...old,
      body_type: car.body_type ?? old.body_type ?? "",
      fuel_type: car.fuel_type && !excludedFuels.includes(car.fuel_type) ? car.fuel_type : old.fuel_type ?? "",
      transmission: car.transmission ?? old.transmission ?? "",
    }));
    setRefined(`Looking for cars like the ${car.year} ${car.make} ${car.model}: similar body, fuel and transmission, up to ${money(next)}. Your filters were updated, so you can see or undo the change.`);
    setSearchTick((tick) => tick + 1);
  }
  // Hide suggested exclusions the user has already applied.
  function pending<T extends Interpretation>(data: T): T {
    return {
      ...data,
      suggestions: {
        exclude_makes: (data.suggestions?.exclude_makes ?? []).filter(
          (make) => !excludedMakes.includes(make),
        ),
        exclude_fuels: (data.suggestions?.exclude_fuels ?? []).filter(
          (fuel) => !excludedFuels.includes(fuel),
        ),
      },
    };
  }
  function choose(key: string, value: string) {
    dirty();
    setFilters((old) => ({ ...old, [key]: value }));
    if (!value) setMandatory((old) => old.filter((item) => item !== key));
  }
  function snapshot(): Snapshot {
    return {
      maximum,
      minimum,
      near,
      excludedMakes,
      excludedFuels,
      filters,
      selectedMakes,
      selectedModels,
      mandatory,
      priorities,
      text,
    };
  }
  function restore(state: Snapshot) {
    setMaximum(state.maximum);
    setMinimum(state.minimum);
    setNear(state.near);
    setExcludedMakes(state.excludedMakes);
    setExcludedFuels(state.excludedFuels);
    setFilters(state.filters);
    setSelectedMakes(state.selectedMakes);
    setSelectedModels(state.selectedModels);
    setMandatory(state.mandatory);
    setPriorities(state.priorities);
    setText(state.text);
  }
  function applyPreferences(values: Record<string, unknown>) {
    const numberText = (value: unknown) =>
      typeof value === "number" ? String(value) : "";
    setMaximum(numberText(values.max_budget));
    setMinimum(numberText(values.min_budget));
    setNear(Boolean(values.include_near_matches));
    setExcludedMakes((values.exclude_makes as string[]) ?? []);
    setExcludedFuels((values.exclude_fuels as string[]) ?? []);
    setSelectedMakes((values.makes as string[]) ?? []);
    setSelectedModels((values.models as string[]) ?? []);
    setMandatory(((values.mandatory as Filter[]) ?? []).filter((key) => key in FILTER_NAMES));
    setPriorities((values.priorities as Partial<Record<Personal, number>>) ?? {});
    setFilters(
      Object.fromEntries(
        CHOICE_FIELDS.map((key) => [
          key,
          values[key] === null || values[key] === undefined ? "" : String(values[key]),
        ]),
      ),
    );
    // The description is now fully represented by the filters.
    setText("");
    setPreview(null);
  }
  async function followUp(event: FormEvent) {
    event.preventDefault();
    const request = followText.trim();
    if (!request || !result || following) return;
    setFollowing(true);
    const shown = [...result.matches, ...result.near_matches].map((m) => m.vehicle);
    try {
      const response = await fetch("/api/v1/recommendations/follow-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: request,
          current: requestBody(),
          shown_years: shown.map((car) => car.year).slice(0, 40),
          shown_mileages: shown.map((car) => car.mileage_km).slice(0, 40),
        }),
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(
          response.status === 429
            ? "Too many changes in a minute. Please wait and try again."
            : typeof data.detail === "string"
              ? data.detail
              : "That change couldn’t be applied. Try different wording or use the filters.",
        );
      setFollowResult({ changes: data.changes ?? [], notes: data.notes ?? [] });
      if (data.understood) {
        undoState.current = snapshot();
        setCanUndo(true);
        applyPreferences(data.preferences ?? {});
        setFollowText("");
        setRefined("");
        setSearchTick((tick) => tick + 1);
      }
    } catch (failure) {
      setFollowResult({
        changes: [],
        notes: [],
        error: failure instanceof Error ? failure.message : "That change couldn’t be applied.",
      });
    } finally {
      setFollowing(false);
    }
  }
  function undoFollowUp() {
    const previous = undoState.current;
    if (!previous) return;
    undoState.current = null;
    setCanUndo(false);
    restore(previous);
    setFollowResult(null);
    setRefined("The last change was undone.");
    setSearchTick((tick) => tick + 1);
  }
  function requestBody() {
    const body: Record<string, unknown> = {
      text,
      include_near_matches: near,
      exclude_demo: excludeDemo,
      exclude_makes: excludedMakes,
      exclude_fuels: excludedFuels,
      sort_by: sortBy,
      criterion_importance: importance,
      makes: selectedMakes,
      models: selectedModels,
      mandatory,
      priorities,
      limit: 8,
    };
    if (maximum !== "") body.max_budget = Number(maximum);
    if (minimum !== "") body.min_budget = Number(minimum);
    for (const [key, value] of Object.entries(filters))
      if (value !== "")
        body[key] =
          key === "min_year" || key === "max_mileage" || key === "min_seats"
            ? Number(value)
            : value;
    return body;
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setLoading(true);
    setError("");
    const body = requestBody();
    try {
      const response = await fetch("/api/v1/recommendations/cars", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: abort.signal,
      });
      const data = await response.json();
      if (!response.ok)
        throw new Error(
          response.status === 429
            ? "Too many searches. Please wait a minute and try again."
            : typeof data.detail === "string"
              ? data.detail
              : "Please check your budget and filter values, then try again.",
        );
      setResult(data as Result);
      sharedSearch.current = false;
      shareState();
      setCompared([]);
      setChanged(false);
      requestAnimationFrame(() => scrollToFinderSection(results.current));
    } catch (failure) {
      if (!abort.signal.aborted)
        setError(
          failure instanceof Error
            ? failure.message
            : "We couldn’t search REVV. Please try again.",
        );
    } finally {
      if (!abort.signal.aborted) setLoading(false);
    }
  }
  const modelNames = [...new Set(models.map((model) => model.name))].sort();
  return (
    <main
      className={`min-h-screen text-white ${compared.length ? "pb-40" : "pb-20"}`}
    >
      <div className="border-b border-white/10 bg-[radial-gradient(ellipse_at_top_right,#193b7144,transparent_60%)]">
        <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8 sm:py-16">
          <div className="mb-6 flex flex-wrap items-center gap-3 text-[10px] font-bold tracking-[.18em]">
            <span className="text-blue-400">REVV SMART CAR FINDER</span>
            <span className="rounded-full border border-blue-300/20 bg-blue-400/10 px-3 py-1.5 text-blue-200">
              AI ADVISOR · TRANSPARENT MATCHING
            </span>
          </div>
          <h1 className="max-w-3xl text-4xl font-semibold leading-[1.05] tracking-[-.045em] sm:text-6xl">
            Your next car.
            <br />
            <span className="revv-gradient-text">A better fit.</span>
          </h1>
          <p className="mt-6 max-w-xl text-sm leading-7 text-slate-400">
            Chat with the REVV advisor, or set your budget and filters yourself.
            Either way we rank active REVV listings and explain the fit, the
            trade-offs and what we can’t verify.
          </p>
          <div className="mt-7 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-300">
            <span>01 &nbsp; Describe your life</span>
            <span>02 &nbsp; Get grounded picks</span>
            <span>03 &nbsp; Fine-tune with filters</span>
          </div>
          <div className="mt-10">
            <CarAdvisor />
          </div>
        </div>
      </div>
      <div id="finder" className="mx-auto max-w-7xl scroll-mt-24 px-5 pt-10 sm:px-8">
        <p className="text-[10px] font-bold tracking-[.2em] text-blue-400">PREFER FILTERS?</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">Smart Car Finder</h2>
      </div>
      <div className="mx-auto grid max-w-7xl gap-8 px-5 pt-9 sm:px-8 lg:grid-cols-[380px_minmax(0,1fr)]">
        <form
          ref={form}
          onSubmit={(event) => void submit(event)}
          onChange={dirty}
        >
          <fieldset disabled={loading} className="min-w-0 space-y-5">
            <section
              className="revv-card rounded-2xl p-5 sm:p-6"
              aria-labelledby="budget-heading"
            >
              <p className="text-[10px] font-bold tracking-[.2em] text-blue-400">
                01 / YOUR BUDGET
              </p>
              <h2
                id="budget-heading"
                className="mb-5 mt-2 text-xl font-semibold tracking-tight"
              >
                What works for you?
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <label className={label}>
                  Minimum NZD{" "}
                  <span className="font-normal text-slate-400">(optional)</span>
                  <input
                    aria-label="Minimum budget NZD"
                    type="number"
                    min="0"
                    max="100000000"
                    step="1"
                    value={minimum}
                    onChange={(event) => setMinimum(event.target.value)}
                    placeholder="No minimum"
                    className={`${input} mt-2`}
                  />
                </label>
                <label className={label}>
                  Maximum NZD
                  <input
                    aria-label="Maximum budget NZD"
                    type="number"
                    min="1000"
                    max="100000000"
                    step="1"
                    value={maximum}
                    onChange={(event) => setMaximum(event.target.value)}
                    placeholder="35,000"
                    className={`${input} mt-2`}
                  />
                </label>
              </div>
              <p className="mt-1 text-[11px] leading-5 text-slate-400">
                Enter a maximum here or include an amount such as $35,000 in
                your description.
              </p>
              <label className="mt-4 flex items-start gap-3 rounded-xl border border-white/10 p-3 text-xs leading-5 text-slate-300">
                <input
                  type="checkbox"
                  className="mt-1 accent-blue-500"
                  checked={near}
                  onChange={(event) => setNear(event.target.checked)}
                />
                <span>
                  Show near matches up to 10% above budget
                  <span className="block text-[11px] text-slate-400">
                    Always separate from your within-budget results.
                  </span>
                </span>
              </label>
              <label className="mt-3 flex items-center gap-3 text-xs text-slate-400">
                <input
                  type="checkbox"
                  className="accent-blue-500"
                  checked={excludeDemo}
                  onChange={(event) => setExcludeDemo(event.target.checked)}
                />
                Hide marked demo listings
              </label>
              <label htmlFor="finder-description" className={`${label} mt-5`}>
                Describe your ideal vehicle
              </label>
              <textarea
                id="finder-description"
                maxLength={1000}
                rows={4}
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  setRefined("");
                  setPreview(null);
                  setApplied(false);
                }}
                className={`${input} resize-y leading-6`}
                placeholder="I have $35,000 and want a sporty European sedan with low kilometres."
              />
              {text.trim() && !preview && (
                <button
                  type="button"
                  onClick={() => void previewText()}
                  disabled={previewing}
                  className="mt-2 min-h-10 rounded-lg border border-blue-300/30 px-3 text-xs font-semibold text-blue-200 hover:bg-blue-500/10 disabled:opacity-60"
                >
                  {previewing ? "Checking…" : "Check what we understood"}
                </button>
              )}
              {preview && (
                <div className="mt-3">
                  <InterpretationReview
                    data={pending(preview)}
                    compact
                    applied={applied}
                    onApply={() => applyInterpretation(preview)}
                    onApplySuggestions={() =>
                      applySuggestions(pending(preview).suggestions)
                    }
                  />
                </div>
              )}
              {applied && !preview && (
                <p role="status" className="mt-2 text-[11px] text-emerald-300">
                  Your description was applied to the filters below. Edit them
                  in “Refine your vehicle preferences”.
                </p>
              )}
              <p className="mt-2 text-[11px] leading-5 text-slate-400">
                Read by REVV’s free, private rules unless AI interpretation
                has been switched on, in which case results say so. Ranking
                always uses transparent rules. Your description isn’t stored.
              </p>
            </section>
            <section
              className="revv-card rounded-2xl p-5 sm:p-6"
              aria-labelledby="priority-heading"
            >
              <p className="text-[10px] font-bold tracking-[.2em] text-blue-400">
                02 / WHAT MATTERS
              </p>
              <h2
                id="priority-heading"
                className="mb-2 mt-2 text-xl font-semibold tracking-tight"
              >
                Make it your kind of drive.
              </h2>
              <p className="mb-5 text-xs leading-6 text-slate-400">
                Choose preferences, then set their importance. We’ll flag
                missing evidence rather than guess.
              </p>
              <div className="space-y-2">
                {PERSONAL.map((item) => (
                  <div
                    key={item.key}
                    className={`rounded-xl border p-3 ${priorities[item.key] ? "border-blue-400/50 bg-blue-500/10" : "border-white/10"}`}
                  >
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-1 accent-blue-500"
                        checked={!!priorities[item.key]}
                        onChange={(event) =>
                          setPriorities((old) => {
                            const next = { ...old };
                            if (event.target.checked) next[item.key] = 2;
                            else delete next[item.key];
                            return next;
                          })
                        }
                      />
                      <span className="flex-1">
                        <span className="block text-xs font-semibold">
                          {item.label}
                        </span>
                        <span className="mt-1 block text-[11px] text-slate-400">
                          {item.detail}
                        </span>
                      </span>
                      <span className="text-blue-400" aria-hidden="true">
                        {item.icon}
                      </span>
                    </label>
                    {priorities[item.key] && (
                      <select
                        aria-label={`${item.label} importance`}
                        value={priorities[item.key]}
                        onChange={(event) =>
                          setPriorities((old) => ({
                            ...old,
                            [item.key]: Number(event.target.value),
                          }))
                        }
                        className={`${input} mt-3 !py-2 !text-xs`}
                      >
                        <option value="1">Nice to have</option>
                        <option value="2">Important</option>
                        <option value="3">Top priority</option>
                      </select>
                    )}
                  </div>
                ))}
              </div>
            </section>
            <details
              open={refineOpen}
              onToggle={(event) => setRefineOpen(event.currentTarget.open)}
              className="revv-card rounded-2xl p-5 sm:p-6"
            >
              <summary className="revv-summary flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold">
                03 / Refine your vehicle preferences
                <svg viewBox="0 0 20 20" aria-hidden="true" className="revv-summary-chevron h-4 w-4 shrink-0 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8l5 5 5-5" /></svg>
              </summary>
              <p className="mb-5 mt-3 text-xs leading-6 text-slate-400">
                Filters are preferences unless you select “Must have”. Budget is
                always required.
              </p>
              {catalogError && (
                <p className="mb-4 text-xs text-amber-200" role="status">
                  {catalogError}
                </p>
              )}
              <label htmlFor="finder-make" className={label}>
                Preferred manufacturers
              </label>
              <select
                id="finder-make"
                className={input}
                value=""
                disabled={selectedMakes.length >= 12}
                onChange={(event) => {
                  if (event.target.value)
                    setSelectedMakes((old) => [...old, event.target.value]);
                }}
              >
                <option value="">Add a manufacturer</option>
                {makes
                  .filter((make) => !selectedMakes.includes(make.name))
                  .map((make) => (
                    <option key={make.id}>{make.name}</option>
                  ))}
              </select>
              <div className="mt-2 flex flex-wrap gap-2">
                {selectedMakes.map((make) => (
                  <button
                    type="button"
                    key={make}
                    aria-label={`Remove ${make}`}
                    onClick={() => {
                      dirty();
                      setSelectedMakes((old) =>
                        old.filter((item) => item !== make),
                      );
                      setSelectedModels([]);
                      setMandatory((old) =>
                        old.filter(
                          (item) =>
                            item !== "models" &&
                            (item !== "makes" || selectedMakes.length > 1),
                        ),
                      );
                    }}
                    className="rounded-full bg-blue-500/20 px-3 py-1.5 text-[11px] text-blue-200"
                  >
                    {make} ×
                  </button>
                ))}
              </div>
              {required("makes", selectedMakes.length > 0)}
              <label htmlFor="finder-model" className={`${label} mt-5`}>
                Preferred models
              </label>
              <select
                id="finder-model"
                value=""
                disabled={!selectedMakes.length || selectedModels.length >= 12}
                className={input}
                onChange={(event) => {
                  if (event.target.value)
                    setSelectedModels((old) => [...old, event.target.value]);
                }}
              >
                <option value="">
                  {selectedMakes.length
                    ? "Add a model"
                    : "Choose a manufacturer first"}
                </option>
                {modelNames
                  .filter((name) => !selectedModels.includes(name))
                  .map((name) => (
                    <option key={name}>{name}</option>
                  ))}
              </select>
              <div className="mt-2 flex flex-wrap gap-2">
                {selectedModels.map((model) => (
                  <button
                    type="button"
                    key={model}
                    aria-label={`Remove model ${model}`}
                    onClick={() => {
                      dirty();
                      setSelectedModels((old) =>
                        old.filter((item) => item !== model),
                      );
                      if (selectedModels.length === 1)
                        setMandatory((old) =>
                          old.filter((item) => item !== "models"),
                        );
                    }}
                    className="rounded-full bg-blue-500/20 px-3 py-1.5 text-[11px] text-blue-200"
                  >
                    {model} ×
                  </button>
                ))}
              </div>
              {required("models", selectedModels.length > 0)}
              {(
                [
                  "body_type",
                  "fuel_type",
                  "transmission",
                  "drivetrain",
                ] as Filter[]
              ).map((key) => (
                <div className="mt-5" key={key}>
                  <label className={label} htmlFor={`finder-${key}`}>
                    {FILTER_NAMES[key]}
                  </label>
                  <select
                    id={`finder-${key}`}
                    className={input}
                    value={filters[key] || ""}
                    onChange={(event) => choose(key, event.target.value)}
                  >
                    <option value="">No preference</option>
                    {OPTIONS[key].map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                  {required(key, !!filters[key])}
                </div>
              ))}
              <div className="mt-5 grid grid-cols-2 gap-3">
                {(["min_year", "max_mileage"] as Filter[]).map((key) => (
                  <div key={key}>
                    <label className={label} htmlFor={`finder-${key}`}>
                      {FILTER_NAMES[key]}
                    </label>
                    <input
                      id={`finder-${key}`}
                      type="number"
                      min={key === "min_year" ? 1900 : 0}
                      max={key === "min_year" ? 2100 : 2000000}
                      step="1"
                      placeholder={
                        key === "min_year" ? "e.g. 2020" : "e.g. 60,000"
                      }
                      className={input}
                      value={filters[key] || ""}
                      onChange={(event) => choose(key, event.target.value)}
                    />
                    {required(key, !!filters[key])}
                  </div>
                ))}
              </div>
              <label className={`${label} mt-5`} htmlFor="finder-min-seats">
                Minimum listed seats
              </label>
              <input
                id="finder-min-seats"
                type="number"
                min="1"
                max="100"
                step="1"
                value={filters.min_seats || ""}
                onChange={(event) => choose("min_seats", event.target.value)}
                placeholder="e.g. 7"
                className={input}
              />
              {required("min_seats", !!filters.min_seats)}
              <label className={`${label} mt-5`} htmlFor="finder-location">
                Preferred NZ location
              </label>
              <input
                id="finder-location"
                list="finder-nz-locations"
                maxLength={100}
                className={input}
                value={filters.location || ""}
                onChange={(event) => choose("location", event.target.value)}
                placeholder="e.g. Auckland"
              />
              <datalist id="finder-nz-locations">
                {LOCATIONS.map((location) => (
                  <option key={location} value={location} />
                ))}
              </datalist>
              {required("location", !!filters.location)}
            </details>
            <details className="revv-card rounded-2xl p-5 sm:p-6">
              <summary className="revv-summary flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold">
                04 / Fine-tune matching & exclusions
                <svg viewBox="0 0 20 20" aria-hidden="true" className="revv-summary-chevron h-4 w-4 shrink-0 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8l5 5 5-5" /></svg>
              </summary>
              <p className="mt-3 text-xs leading-6 text-slate-400">
                Importance changes ranking, never your hard limits. A weight
                only applies when that criterion is selected in your filters or
                interpreted text.
              </p>
              <label className={`${label} mt-5`} htmlFor="finder-sort">
                Ranking order for the next search
              </label>
              <select
                id="finder-sort"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value)}
                className={input}
              >
                <option value="match">Best supported fit</option>
                <option value="price">Lowest asking price</option>
                <option value="newest">Newest model year</option>
                <option value="mileage">Lowest kilometres</option>
              </select>
              <div className="mt-5 grid grid-cols-2 gap-3">
                {(
                  [
                    "budget",
                    "makes",
                    "models",
                    "body_type",
                    "min_year",
                    "max_mileage",
                    "fuel_type",
                    "transmission",
                    "drivetrain",
                    "location",
                    "min_seats",
                  ] as const
                ).map((key) => (
                  <label key={key} className={label}>
                    {key === "budget" ? "Budget" : FILTER_NAMES[key]} importance
                    <select
                      aria-label={`${key === "budget" ? "Budget" : FILTER_NAMES[key]} ranking importance`}
                      value={importance[key] ?? 2}
                      onChange={(event) =>
                        setImportance((old) => ({
                          ...old,
                          [key]: Number(event.target.value),
                        }))
                      }
                      className={`${input} mt-2 !py-2 !text-xs`}
                    >
                      <option value="1">Lower</option>
                      <option value="2">Normal</option>
                      <option value="3">Higher</option>
                    </select>
                  </label>
                ))}
              </div>
              <label htmlFor="finder-exclude-make" className={`${label} mt-5`}>
                Exclude manufacturers (hard rule)
              </label>
              <select
                id="finder-exclude-make"
                value=""
                disabled={excludedMakes.length >= 12}
                className={input}
                onChange={(event) => {
                  if (event.target.value)
                    setExcludedMakes((old) => [...old, event.target.value]);
                }}
              >
                <option value="">Add a manufacturer to exclude</option>
                {makes
                  .filter((make) => !excludedMakes.includes(make.name))
                  .map((make) => (
                    <option key={make.id}>{make.name}</option>
                  ))}
              </select>
              <div className="mt-2 flex flex-wrap gap-2">
                {excludedMakes.map((make) => (
                  <button
                    key={make}
                    type="button"
                    onClick={() => {
                      dirty();
                      setExcludedMakes((old) =>
                        old.filter((item) => item !== make),
                      );
                    }}
                    className="rounded-full bg-amber-400/10 px-3 py-2 text-[11px] text-amber-200"
                    aria-label={`Stop excluding ${make}`}
                  >
                    {make} ×
                  </button>
                ))}
              </div>
              <p className={`${label} mt-5`}>Exclude fuel types (hard rule)</p>
              <div className="grid grid-cols-2 gap-3">
                {OPTIONS.fuel_type.map((fuel) => (
                  <label
                    key={fuel}
                    className="flex items-center gap-2 text-xs text-slate-300"
                  >
                    <input
                      type="checkbox"
                      className="accent-blue-500"
                      checked={excludedFuels.includes(fuel)}
                      onChange={(event) =>
                        setExcludedFuels((old) =>
                          event.target.checked
                            ? [...old, fuel]
                            : old.filter((item) => item !== fuel),
                        )
                      }
                    />
                    {fuel}
                  </label>
                ))}
              </div>
              <p className="mt-3 text-[11px] leading-5 text-slate-400">
                Unknown fuel entries are excluded too, since their fuel cannot
                be guaranteed. Preferred and excluded choices must not conflict.
              </p>
            </details>
            {error && (
              <p
                role="alert"
                className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm leading-6 text-red-200"
              >
                {error}
              </p>
            )}
            <button
              disabled={loading}
              className="revv-btn-primary flex min-h-14 w-full items-center justify-between rounded-xl px-6 py-4 text-sm font-bold disabled:opacity-60"
              type="submit"
            >
              <span>
                {loading ? "Finding your matches…" : "Find my matches"}
              </span>
              <span aria-hidden="true">{loading ? "◌" : "↗"}</span>
            </button>
            <p className="text-center text-[11px] text-slate-400">
              No account needed. Only active, public REVV listings.
            </p>
          </fieldset>
        </form>
        <section
          ref={results}
          aria-labelledby="finder-results-heading"
          aria-busy={loading}
          className="scroll-mt-28"
        >
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold tracking-[.2em] text-blue-400">
                YOUR SHORTLIST
              </p>
              <h2
                id="finder-results-heading"
                className="mt-2 text-2xl font-semibold tracking-tight"
              >
                {result
                  ? "Your REVV matches"
                  : "Good choices start with a good fit."}
              </h2>
            </div>
            {result && (
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="text-slate-400">
                  {result.candidates_considered} eligible listings considered
                </span>
                <button
                  type="button"
                  onClick={() => void saveSearch()}
                  className="min-h-10 font-semibold text-blue-300 hover:text-blue-200"
                >
                  Save search ☆
                </button>
                <button
                  type="button"
                  onClick={() => void copyLink()}
                  className="min-h-10 font-semibold text-blue-300 hover:text-blue-200"
                >
                  Share search ⧉
                </button>
                <button
                  type="button"
                  onClick={() => scrollToFinderSection(form.current)}
                  className="min-h-10 font-semibold text-blue-300 hover:text-blue-200"
                >
                  Adjust preferences ↑
                </button>
              </div>
            )}
          </div>
          {result && (result.matches.length > 0 || result.near_matches.length > 0) && (
            <div className="mb-5 flex flex-wrap items-center gap-2" aria-label="Refine results">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Refine</span>
              {([
                ["cheaper", "↓ Cheaper"],
                ["newer", "↑ Newer"],
                ["lower_km", "↓ Lower km"],
                ["wider", "⤢ Wider search"],
              ] as const).map(([kind, text]) => (
                <button
                  key={kind}
                  type="button"
                  disabled={loading}
                  onClick={() => refine(kind)}
                  className="revv-glass min-h-10 rounded-full px-4 text-xs font-semibold text-slate-100 transition hover:border-blue-400/50 hover:bg-blue-500/15 disabled:opacity-50"
                >
                  {text}
                </button>
              ))}
            </div>
          )}
          {result && (
            <form
              onSubmit={followUp}
              className="revv-glass mb-5 rounded-2xl p-3 sm:p-4"
              aria-label="Tell REVV what to change"
            >
              <label htmlFor="finder-follow-up" className="text-[11px] font-semibold uppercase tracking-wider text-blue-200">
                Tell REVV what to change
              </label>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <input
                  id="finder-follow-up"
                  value={followText}
                  onChange={(event) => setFollowText(event.target.value)}
                  maxLength={300}
                  placeholder="e.g. cheaper, no diesel, automatic only"
                  autoComplete="off"
                  className="min-h-11 flex-1 rounded-xl border border-white/10 bg-[#081426] px-4 text-sm text-white placeholder:text-slate-400 focus:border-blue-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={following || loading || !followText.trim()}
                  className="min-h-11 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-50"
                >
                  {following ? "Applying…" : "Apply change"}
                </button>
              </div>
              {followResult && (
                <div role="status" className="mt-3 text-xs leading-6">
                  {followResult.error && <p className="text-amber-200">{followResult.error}</p>}
                  {followResult.changes.length > 0 && (
                    <>
                      <ul className="flex flex-wrap gap-2">
                        {followResult.changes.map((change) => (
                          <li
                            key={change.label}
                            className="rounded-full border border-cyan-300/25 bg-cyan-400/10 px-3 py-1 text-cyan-100"
                          >
                            ✓ {change.label}
                          </li>
                        ))}
                      </ul>
                      <p className="mt-2 text-slate-400">
                        Your filters were updated and the search re-ran.{" "}
                        {canUndo && (
                          <button
                            type="button"
                            onClick={undoFollowUp}
                            disabled={loading}
                            className="font-semibold text-blue-300 underline-offset-2 hover:underline"
                          >
                            Undo
                          </button>
                        )}
                      </p>
                    </>
                  )}
                  {followResult.notes.map((note) => (
                    <p key={note} className="text-slate-400">{note}</p>
                  ))}
                </div>
              )}
            </form>
          )}
          {refined && !loading && (
            <p role="status" className="mb-5 rounded-xl border border-cyan-300/20 bg-cyan-400/5 p-3 text-xs text-cyan-100">
              {refined}
            </p>
          )}
          {loading && (
            <div
              role="status"
              className="mb-5 rounded-xl border border-blue-400/30 bg-blue-400/10 p-4 text-sm text-blue-200"
            >
              Checking active listings against your requirements…
            </div>
          )}
          {changed && (
            <p
              role="status"
              className="mb-5 rounded-xl bg-amber-400/10 p-4 text-xs text-amber-200"
            >
              Your preferences changed. Select “Find my matches” to update these
              results.
            </p>
          )}
          {!result ? (
            <div className="rounded-2xl border border-dashed border-[#31445f] bg-[#0d1c30] p-7 sm:p-10">
              <div className="relative mb-6 -ml-2 w-fit">
                <span aria-hidden="true" className="absolute inset-x-3 bottom-0 h-5 rounded-full bg-blue-500/20 blur-xl" />
                <RevvCarMark size={96} motion="hover" />
              </div>
              <h3 className="text-xl font-semibold">
                Less scrolling. Clearer trade-offs.
              </h3>
              <p className="mt-4 max-w-md text-sm leading-7 text-slate-400">
                Tell us what you’re looking for. Your shortlist will use the
                vehicles actually advertised on REVV, with their real asking
                prices and listing photos.
              </p>
              <div className="mt-8 grid gap-5 border-t border-white/10 pt-7 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold text-blue-200">
                    Hard limits stay hard
                  </p>
                  <p className="mt-2 text-xs leading-6 text-slate-400">
                    Budget and “Must have” filters control eligibility.
                  </p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-blue-200">
                    Every match has a reason
                  </p>
                  <p className="mt-2 text-xs leading-6 text-slate-400">
                    See matches, compromises and missing evidence.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="mb-5 rounded-xl border border-white/10 bg-[#0d1c30] p-4 text-xs leading-6 text-slate-400">
                <p className="font-semibold text-slate-200">
                  Within-budget limit:{" "}
                  {money(Number(result.preferences.max_budget))}
                </p>
                <p>
                  Fit scores describe known listing criteria, not vehicle
                  quality, reliability or a purchase recommendation.
                </p>
                {result.notes.map((note) => (
                  <p key={note} className="mt-2">
                    {note}
                  </p>
                ))}
              </div>
              {(Object.keys(result.interpreted).length > 0 ||
                (result.unsupported ?? []).length > 0) && (
                <div className="mb-5">
                  <InterpretationReview
                    data={{ ...pending(result), notes: [] }}
                    onApply={() => applyInterpretation(result)}
                    onApplySuggestions={() =>
                      applySuggestions(pending(result).suggestions)
                    }
                    applied={applied}
                  />
                </div>
              )}
              {result.insights?.headline && <FinderInsights insights={result.insights} />}
              {result.matches.length === 0 ? (
                <div
                  role="status"
                  className="revv-card rounded-2xl p-8"
                >
                  <h3 className="text-lg font-semibold">
                    No matches within your hard limits.
                  </h3>
                  <p className="mt-3 text-sm leading-7 text-slate-400">
                    {result.empty_message}
                  </p>
                  {(result.relaxation_options ?? []).length > 0 && (
                    <div className="mt-5 space-y-2">
                      <p className="text-xs text-slate-400">
                        Optional adjustments — nothing changes until you choose
                        one and search again:
                      </p>
                      {result.relaxation_options.map((option) => (
                        <button
                          key={option.field}
                          type="button"
                          className="block min-h-11 rounded-xl border border-blue-300/30 px-4 py-2 text-left text-xs font-semibold text-blue-200"
                          onClick={() => {
                            if (option.action === "near") setNear(true);
                            else if (option.action === "soften")
                              setMandatory((old) =>
                                old.filter((key) => key !== option.field),
                              );
                            dirty();
                            scrollToFinderSection(form.current);
                          }}
                        >
                          {option.label} ↗
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="grid items-start gap-5 xl:grid-cols-2">
                  {result.matches.map((match) => (
                    <RecommendationCard
                      key={match.vehicle.id}
                      match={match}
                      selected={compared.some(
                        (item) => item.vehicle.id === match.vehicle.id,
                      )}
                      compareDisabled={
                        compared.length >= 3 &&
                        !compared.some(
                          (item) => item.vehicle.id === match.vehicle.id,
                        )
                      }
                      onCompare={() => toggleCompare(match)}
                      onSimilar={() => similarTo(match)}
                      highlights={result.insights?.highlights[String(match.vehicle.id)]}
                    />
                  ))}
                </div>
              )}
              {result.near_matches.length > 0 && (
                <section className="mt-9" aria-labelledby="near-match-heading">
                  <p className="text-[10px] font-bold tracking-[.2em] text-amber-300">
                    OPTIONAL / OVER BUDGET
                  </p>
                  <h3
                    id="near-match-heading"
                    className="mt-2 text-xl font-semibold"
                  >
                    Near matches, with a clear trade-off.
                  </h3>
                  <p className="mb-5 mt-3 text-xs leading-6 text-slate-400">
                    These exceed your maximum budget by up to 10%. All other
                    mandatory filters still apply.
                  </p>
                  <div className="grid items-start gap-5 xl:grid-cols-2">
                    {result.near_matches.map((match) => (
                      <RecommendationCard
                        key={match.vehicle.id}
                        match={match}
                        selected={compared.some(
                          (item) => item.vehicle.id === match.vehicle.id,
                        )}
                        compareDisabled={
                          compared.length >= 3 &&
                          !compared.some(
                            (item) => item.vehicle.id === match.vehicle.id,
                          )
                        }
                        onCompare={() => toggleCompare(match)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
          <p className="mt-7 max-w-2xl text-[11px] leading-6 text-slate-400">
            Listing information is supplied by sellers and isn’t independently
            verified by this tool. Check condition, specification and
            suitability yourself. Demonstration listings are clearly marked and
            are not for sale.
          </p>
        </section>
      </div>
      <VehicleComparison matches={compared} clear={() => setCompared([])} />
    </main>
  );
}
