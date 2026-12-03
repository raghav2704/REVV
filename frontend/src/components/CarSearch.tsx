
"use client";

import CarPlaceholder from "./CarPlaceholder";
import { demoLabel } from "@/lib/demo";
import Link from "next/link";
import {
  useEffect,
  useMemo,
  useState,
} from "react";

const API = "";

export type VehiclePhoto = {
  id: number;
  url: string;
  is_cover: boolean;
  position: number;
};

export type Car = {
  id: number;
  make: string;
  model: string;
  year: number;
  price_nzd: number;
  mileage_km: number;
  location: string;
  variant?: string | null;
  body_type?: string | null;
  exterior_colour?: string | null;
  seats?: number | null;
  fuel_type?: string | null;
  transmission?: string | null;
  drivetrain?: string | null;
  engine_cc?: number | null;
  condition?: string | null;
  vehicle_origin?: string | null;
  description?: string | null;
  images?: VehiclePhoto[];
};

type VehicleMake = {
  id: number;
  name: string;
};

type VehicleModel = {
  id: number;
  make_id: number;
  name: string;
};

type SortOption =
  | "recent"
  | "price-low"
  | "price-high"
  | "year-new"
  | "year-old"
  | "mileage-low"
  | "mileage-high";

const inputClass =
  "w-full min-h-12 rounded-xl border border-[#30415D] bg-[#111E32] px-4 py-3 text-sm text-white placeholder:text-slate-400 outline-none transition hover:border-blue-400/50 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-50";

const SPEC_OPTIONS = {
  body_type: ["Sedan", "SUV", "Hatchback", "Wagon", "Coupe", "Convertible", "Ute", "Van", "People Mover", "Other"],
  fuel_type: ["Petrol", "Diesel", "Hybrid", "Plug-in Hybrid", "Electric", "Other"],
  transmission: ["Automatic", "Manual", "CVT", "Other"],
  drivetrain: ["FWD", "RWD", "AWD", "4WD", "Other"],
  condition: ["New", "Used", "Demonstrator"],
} as const;

type SpecFilter = keyof typeof SPEC_OPTIONS;

const labelClass =
  "mb-2 block text-xs font-bold uppercase tracking-[0.1em] text-slate-300";

function money(value: number): string {
  return new Intl.NumberFormat("en-NZ", {
    style: "currency",
    currency: "NZD",
    maximumFractionDigits: 0,
  }).format(value);
}

function number(value: number): string {
  return new Intl.NumberFormat("en-NZ").format(value);
}

function photoUrl(url: string): string {
  // Use the same URL on the server and in the browser.
  // Next.js forwards /uploads requests to the FastAPI backend.
  const fallback =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 640 400'%3E%3Crect width='640' height='400' fill='%23111E32'/%3E%3Ctext x='320' y='205' fill='%2394A3B8' font-size='24' text-anchor='middle'%3ENo photo available%3C/text%3E%3C/svg%3E";

  if (!url || !url.trim()) return fallback;

  try {
    if (url.startsWith("/") && !url.startsWith("//")) {
      return url;
    }

    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return fallback;
    }

    if (
      ["127.0.0.1", "localhost"].includes(parsed.hostname) &&
      parsed.port === "8000" &&
      parsed.pathname.startsWith("/uploads/")
    ) {
      return `${parsed.pathname}${parsed.search}`;
    }

    return parsed.toString();
  } catch {
    return fallback;
  }
}

function coverPhoto(
  images: VehiclePhoto[] = []
): VehiclePhoto | undefined {
  const sorted = [...images].sort(
    (a, b) =>
      a.position - b.position || a.id - b.id
  );

  return (
    sorted.find((image) => image.is_cover) ??
    sorted[0]
  );
}

/* ============================================================
   VEHICLE GALLERY

   Preserved export for the existing vehicle detail pages.
============================================================ */

export function VehicleGallery({
  images,
  title,
  bodyType,
  make,
}: {
  images: VehiclePhoto[];
  title: string;
  bodyType?: string | null;
  make?: string | null;
}) {
  const sorted = useMemo(
    () =>
      [...images].sort(
        (a, b) =>
          a.position - b.position || a.id - b.id
      ),
    [images]
  );

  const [activeIndex, setActiveIndex] = useState(0);

  const coverIndex = Math.max(
    0,
    sorted.findIndex((image) => image.is_cover)
  );

  const selectedIndex =
    activeIndex >= 0 &&
    activeIndex < sorted.length
      ? activeIndex
      : coverIndex;

  if (sorted.length === 0) {
    return (
      <div className="aspect-[16/8] overflow-hidden rounded-2xl border border-white/10">
        <CarPlaceholder bodyType={bodyType} make={make} caption="The seller hasn’t added photos yet" />
      </div>
    );
  }

  const active = sorted[selectedIndex];

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-2xl bg-[#0B1628]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photoUrl(active.url)}
          alt={`${title} — photo ${selectedIndex + 1}`}
          className="aspect-video w-full object-contain"
        />

        <div className="absolute bottom-4 right-4 rounded-full border border-white/15 bg-black/70 px-4 py-2 text-xs font-bold text-white backdrop-blur-md">
          {selectedIndex + 1} / {sorted.length}
        </div>

        {sorted.length > 1 && (
          <>
            <button
              type="button"
              onClick={() =>
                setActiveIndex(
                  (selectedIndex - 1 + sorted.length) %
                    sorted.length
                )
              }
              aria-label="Previous photo"
              className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-blue-600"
            >
              ←
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveIndex(
                  (selectedIndex + 1) % sorted.length
                )
              }
              aria-label="Next photo"
              className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white transition hover:bg-blue-600"
            >
              →
            </button>
          </>
        )}
      </div>

      {sorted.length > 1 && (
        // Phones: one swipeable row instead of a ragged second line of thumbnails.
        <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1 sm:mx-0 sm:grid sm:grid-cols-6 sm:overflow-visible sm:px-0 sm:pb-0">
          {sorted.map((image, index) => (
            <button
              key={image.id}
              type="button"
              onClick={() => setActiveIndex(index)}
              aria-label={`View photo ${index + 1} of ${sorted.length}`}
              aria-pressed={selectedIndex === index}
              className={`revv-press w-[22%] min-w-16 shrink-0 snap-start overflow-hidden rounded-xl border-2 sm:w-auto ${
                selectedIndex === index
                  ? "border-blue-500"
                  : "border-transparent hover:border-blue-300"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={photoUrl(image.url)}
                alt=""
                className="aspect-square w-full bg-[#0b1423] object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ============================================================
   VEHICLE LISTING CARD
============================================================ */

function VehicleCard({ car }: { car: Car }) {
  const image = coverPhoto(car.images);
  const imageCount = car.images?.length ?? 0;
  const model = demoLabel(car.model);
  const title = `${car.year} ${car.make} ${model.clean}`;

  return (
    <article className="revv-card revv-card-hover group flex h-full flex-col overflow-hidden rounded-2xl motion-reduce:transform-none">
      <Link
        href={`/cars/${car.id}`}
        aria-label={`View ${title}${model.isDemo ? " — DEMO — NOT FOR SALE" : ""}`}
        className="relative block aspect-[16/10] overflow-hidden bg-[#0b1423]"
      >
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photoUrl(image.url)}
            alt={title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.06] motion-reduce:transform-none"
          />
        ) : (
          <CarPlaceholder bodyType={car.body_type} make={car.make} />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060b14] via-transparent to-transparent opacity-80" aria-hidden="true" />
        <span className="absolute left-3 top-3 rounded-lg bg-black/60 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-white backdrop-blur-sm">
          {car.year}
        </span>
        {model.isDemo && (
          <span className="revv-demo-badge absolute right-3 top-3">DEMO — NOT FOR SALE</span>
        )}
        {imageCount > 0 && (
          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-lg bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 7h3l2-3h6l2 3h3v12H4zM12 17a4 4 0 100-8 4 4 0 000 8z" /></svg>
            {imageCount}
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex-1">
          <h3 className="line-clamp-2 text-lg font-semibold tracking-tight text-white">
            <Link href={`/cars/${car.id}`} className="hover:text-blue-200">{title}</Link>
          </h3>
          <p className="revv-price tabular mt-2 text-2xl font-semibold tracking-tight">
            {money(car.price_nzd)}
          </p>
          <dl className="mt-4 grid grid-cols-2 gap-2 border-t border-white/[0.07] pt-4 text-xs">
            <div className="rounded-lg bg-white/[0.03] px-3 py-2">
              <dt className="text-slate-400">Kilometres</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-200">{number(car.mileage_km)}</dd>
            </div>
            <div className="rounded-lg bg-white/[0.03] px-3 py-2">
              <dt className="text-slate-400">Location</dt>
              <dd className="mt-0.5 truncate font-medium text-slate-200">{car.location || "—"}</dd>
            </div>
          </dl>
          {(car.fuel_type || car.transmission || car.body_type) && (
            <p className="mt-3 flex flex-wrap gap-1.5">
              {[car.body_type, car.fuel_type, car.transmission].filter(Boolean).map((tag) => (
                <span key={tag} className="rounded-full border border-white/10 px-2.5 py-1 text-[11px] text-slate-300">{tag}</span>
              ))}
            </p>
          )}
        </div>
        <Link
          href={`/cars/${car.id}`}
          className="mt-5 flex min-h-11 items-center justify-between rounded-xl border border-white/10 px-4 text-sm font-semibold text-slate-100 transition group-hover:border-blue-400/50 group-hover:bg-blue-500/10"
        >
          View vehicle <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
        </Link>
      </div>
    </article>
  );
}

/* ============================================================
   ADVANCED MARKETPLACE SEARCH
============================================================ */

export default function CarSearch({
  cars,
}: {
  cars: Car[];
}) {
  const [makes, setMakes] = useState<VehicleMake[]>([]);
  const [models, setModels] = useState<VehicleModel[]>([]);

  const [catalogueError, setCatalogueError] = useState(false);
  const [modelsLoading, setModelsLoading] = useState(false);

  const PAGE_SIZE = 12;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  // Phones: filters fold away so the first cars are one scroll from the search box.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState("");

  const [make, setMake] = useState("");
  const [model, setModel] = useState("");

  const [makeSearch, setMakeSearch] = useState("");
  const [modelSearch, setModelSearch] = useState("");

  const [minYear, setMinYear] = useState("");
  const [maxYear, setMaxYear] = useState("");

  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");

  const [minMileage, setMinMileage] = useState("");
  const [maxMileage, setMaxMileage] = useState("");

  const [location, setLocation] = useState("");
  const [specFilters, setSpecFilters] = useState<Record<SpecFilter, string>>({
    body_type: "",
    fuel_type: "",
    transmission: "",
    drivetrain: "",
    condition: "",
  });

  function setSpecFilter(field: SpecFilter, value: string) {
    setSpecFilters((previous) => ({ ...previous, [field]: value }));
  }
  const [sort, setSort] = useState<SortOption>("recent");

  const [showAdvanced, setShowAdvanced] = useState(false);

  const selectedMakeId = useMemo(
    () =>
      makes.find(
        (item) =>
          item.name.toLowerCase() === make.toLowerCase()
      )?.id ?? null,
    [makes, make]
  );

  // Load manufacturers from the real REVV catalogue.
  useEffect(() => {
    const controller = new AbortController();

    async function loadMakes() {
      try {
        const response = await fetch(
          `${API}/api/v1/vehicle-makes`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error("Catalogue unavailable");
        }

        const data: unknown = await response.json();

        if (!Array.isArray(data)) {
          throw new Error("Invalid catalogue response");
        }

        if (!controller.signal.aborted) {
          setMakes(data as VehicleMake[]);
          setCatalogueError(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setCatalogueError(true);
        }
      }
    }

    void loadMakes();

    return () => controller.abort();
  }, []);

  // Load models only for the selected manufacturer.
  useEffect(() => {
    const controller = new AbortController();

    if (selectedMakeId === null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: loads/resets data when inputs change; verified working, refactor deferred to avoid regressions
      setModels([]);
      setModelsLoading(false);
      return () => controller.abort();
    }

    async function loadModels(id: number) {
      setModelsLoading(true);
      setModels([]);

      try {
        const response = await fetch(
          `${API}/api/v1/vehicle-makes/${id}/models`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error("Models unavailable");
        }

        const data: unknown = await response.json();

        if (!Array.isArray(data)) {
          throw new Error("Invalid models response");
        }

        if (!controller.signal.aborted) {
          setModels(data as VehicleModel[]);
        }
      } catch {
        if (!controller.signal.aborted) {
          setModels([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setModelsLoading(false);
        }
      }
    }

    void loadModels(selectedMakeId);

    return () => controller.abort();
  }, [selectedMakeId]);

  // Fallback makes are based on actual listings.
  const availableMakes = useMemo(() => {
    const names = new Set<string>();

    for (const item of makes) {
      if (item.name !== "Other") names.add(item.name);
    }

    for (const car of cars) {
      if (car.make.trim()) names.add(car.make.trim());
    }

    return [...names].sort((a, b) =>
      a.localeCompare(b)
    );
  }, [makes, cars]);

  // Include both catalogue models and existing listing models.
  const availableModels = useMemo(() => {
    if (!make) return [];

    const names = new Set<string>();

    for (const item of models) {
      names.add(item.name);
    }

    for (const car of cars) {
      if (
        car.make.toLowerCase() === make.toLowerCase() &&
        car.model.trim()
      ) {
        names.add(car.model.trim());
      }
    }

    return [...names].sort((a, b) =>
      a.localeCompare(b)
    );
  }, [models, cars, make]);

  const filteredMakes = useMemo(
    () =>
      availableMakes.filter((item) =>
        item.toLowerCase().includes(
          makeSearch.trim().toLowerCase()
        )
      ),
    [availableMakes, makeSearch]
  );

  const filteredModels = useMemo(
    () =>
      availableModels.filter((item) =>
        item.toLowerCase().includes(
          modelSearch.trim().toLowerCase()
        )
      ),
    [availableModels, modelSearch]
  );

  const locations = useMemo(
    () =>
      [...new Set(
        cars.map((car) => car.location.trim()).filter(Boolean)
      )].sort((a, b) => a.localeCompare(b)),
    [cars]
  );

  const currentYear = new Date().getFullYear();

  const yearOptions = useMemo(
    () =>
      Array.from(
        { length: currentYear + 2 - 1980 },
        (_, index) => currentYear + 1 - index
      ),
    [currentYear]
  );

  const filteredCars = useMemo(() => {
    const query = search.trim().toLowerCase();

    function matchesMin(value: number, min: string) {
      return (
        min.trim() === "" ||
        value >= Number(min)
      );
    }

    function matchesMax(value: number, max: string) {
      return (
        max.trim() === "" ||
        value <= Number(max)
      );
    }

    const results = cars.filter((car) => {
      const searchable = [
        car.make,
        car.model,
        car.year,
        car.location,
      ]
        .join(" ")
        .toLowerCase();

      if (query && !searchable.includes(query)) {
        return false;
      }

      if (
        make &&
        car.make.toLowerCase() !== make.toLowerCase()
      ) {
        return false;
      }

      if (
        model &&
        car.model.toLowerCase() !== model.toLowerCase()
      ) {
        return false;
      }

      if (
        location &&
        car.location !== location
      ) {
        return false;
      }

      if (
        (Object.keys(specFilters) as SpecFilter[]).some(
          (field) =>
            specFilters[field] !== "" &&
            (car[field] ?? "").toLowerCase() !== specFilters[field].toLowerCase()
        )
      ) {
        return false;
      }

      if (
        !matchesMin(car.price_nzd, minPrice) ||
        !matchesMax(car.price_nzd, maxPrice)
      ) {
        return false;
      }

      if (
        !matchesMin(car.year, minYear) ||
        !matchesMax(car.year, maxYear)
      ) {
        return false;
      }

      if (
        !matchesMin(car.mileage_km, minMileage) ||
        !matchesMax(car.mileage_km, maxMileage)
      ) {
        return false;
      }

      return true;
    });

    return [...results].sort((a, b) => {
      switch (sort) {
        case "price-low":
          return a.price_nzd - b.price_nzd;

        case "price-high":
          return b.price_nzd - a.price_nzd;

        case "year-new":
          return b.year - a.year || b.id - a.id;

        case "year-old":
          return a.year - b.year || a.id - b.id;

        case "mileage-low":
          return a.mileage_km - b.mileage_km;

        case "mileage-high":
          return b.mileage_km - a.mileage_km;

        default:
          // Current API does not expose a creation timestamp.
          // Higher listing IDs are treated as more recently added.
          return b.id - a.id;
      }
    });
  }, [
    cars,
    search,
    make,
    model,
    location,
    specFilters,
    minYear,
    maxYear,
    minPrice,
    maxPrice,
    minMileage,
    maxMileage,
    sort,
  ]);

  const hasFilters = Boolean(
    search ||
      make ||
      model ||
      location ||
      Object.values(specFilters).some(Boolean) ||
      minYear ||
      maxYear ||
      minPrice ||
      maxPrice ||
      minMileage ||
      maxMileage ||
      sort !== "recent"
  );

  const filterCount = [
    search,
    make,
    model,
    location,
    ...Object.values(specFilters),
    minYear,
    maxYear,
    minPrice,
    maxPrice,
    minMileage,
    maxMileage,
  ].filter(Boolean).length;

  function clearFilters() {
    setVisibleCount(PAGE_SIZE);
    setSearch("");
    setMake("");
    setModel("");
    setMakeSearch("");
    setModelSearch("");
    setMinYear("");
    setMaxYear("");
    setMinPrice("");
    setMaxPrice("");
    setMinMileage("");
    setMaxMileage("");
    setLocation("");
    setSpecFilters({body_type: "", fuel_type: "", transmission: "", drivetrain: "", condition: ""});
    setSort("recent");
  }

  function changeMake(value: string) {
    setMake(value);
    setModel("");
    setModelSearch("");
  }

  const invalidRange =
    (minPrice !== "" &&
      maxPrice !== "" &&
      Number(minPrice) > Number(maxPrice)) ||
    (minYear !== "" &&
      maxYear !== "" &&
      Number(minYear) > Number(maxYear)) ||
    (minMileage !== "" &&
      maxMileage !== "" &&
      Number(minMileage) > Number(maxMileage));

  return (
    <div className="space-y-8">
      {/* SEARCH PANEL */}

      <div className="revv-glass overflow-hidden rounded-3xl text-white shadow-2xl shadow-black/30">
        <div className="border-b border-white/[0.07] px-6 py-6 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="revv-eyebrow">Search &amp; filter</p>

              <h3 className="mt-2 text-2xl font-semibold tracking-tight text-white">
                Narrow it down{filterCount > 0 && (
                  <span className="ml-3 rounded-full bg-blue-500/20 px-2.5 py-1 align-middle text-xs font-semibold text-blue-200">
                    {filterCount} active
                  </span>
                )}
              </h3>

              <p className="mt-2 text-sm text-slate-400">
                Filter by make, price, year, kilometres, location and specs.
              </p>
            </div>

            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-bold text-blue-200 transition hover:bg-white/10"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>

        <div className="space-y-6 p-6 sm:p-8">
          {/* KEYWORD SEARCH */}

          <div>
            <label
              htmlFor="marketplace-search"
              className={labelClass}
            >
              Search vehicles
            </label>

            <input
              id="marketplace-search"
              type="search"
              value={search}
              onChange={(event) =>
                setSearch(event.target.value)
              }
              placeholder="Search BMW, 320i, Toyota, Auckland..."
              className={inputClass}
            />
          </div>

          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="marketplace-filters"
            onClick={() => setFiltersOpen((open) => !open)}
            className="revv-press flex min-h-12 w-full items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-4 text-sm font-semibold text-slate-100 hover:border-blue-400/40 md:hidden"
          >
            <span className="inline-flex items-center gap-2">
              <svg viewBox="0 0 24 24" className="h-4 w-4 text-blue-300" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4" /></svg>
              {filtersOpen ? "Hide filters" : "Make, price, year & more"}
              {filterCount > 0 && <span className="revv-badge">{filterCount}<span className="sr-only"> active</span></span>}
            </span>
            <svg viewBox="0 0 20 20" aria-hidden="true" className={`h-4 w-4 text-slate-400 transition-transform motion-reduce:transition-none ${filtersOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8l5 5 5-5" /></svg>
          </button>

          <div id="marketplace-filters" className={`${filtersOpen ? "block" : "hidden"} space-y-6 md:block`}>
          {/* MAIN FILTERS */}

          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            {/* MAKE */}

            <div>
              <label
                htmlFor="marketplace-make"
                className={labelClass}
              >
                Manufacturer
              </label>

              <input
                type="search"
                aria-label="Search manufacturers"
                value={makeSearch}
                onChange={(event) =>
                  setMakeSearch(event.target.value)
                }
                placeholder="Search makes..."
                className={`${inputClass} mb-2`}
              />

              <select
                id="marketplace-make"
                value={make}
                onChange={(event) =>
                  changeMake(event.target.value)
                }
                className={inputClass}
              >
                <option value="">All makes</option>

                {filteredMakes.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}

                {make &&
                  !filteredMakes.includes(make) && (
                    <option value={make}>{make}</option>
                  )}
              </select>
            </div>

            {/* MODEL */}

            <div>
              <label
                htmlFor="marketplace-model"
                className={labelClass}
              >
                Model
              </label>

              <input
                type="search"
                aria-label="Search models"
                value={modelSearch}
                disabled={!make}
                onChange={(event) =>
                  setModelSearch(event.target.value)
                }
                placeholder={
                  make
                    ? "Search models..."
                    : "Choose a make first"
                }
                className={`${inputClass} mb-2`}
              />

              <select
                id="marketplace-model"
                value={model}
                disabled={!make || modelsLoading}
                onChange={(event) =>
                  setModel(event.target.value)
                }
                className={inputClass}
              >
                <option value="">
                  {!make
                    ? "All models"
                    : modelsLoading
                      ? "Loading models..."
                      : "All models"}
                </option>

                {filteredModels.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}

                {model &&
                  !filteredModels.includes(model) && (
                    <option value={model}>{model}</option>
                  )}
              </select>
            </div>

            {/* PRICE MIN */}

            <div>
              <label
                htmlFor="marketplace-min-price"
                className={labelClass}
              >
                Min price (NZD)
              </label>

              <input
                id="marketplace-min-price"
                type="number"
                min={0}
                step={1000}
                value={minPrice}
                onChange={(event) =>
                  setMinPrice(event.target.value)
                }
                placeholder="No minimum"
                className={inputClass}
              />
            </div>

            {/* PRICE MAX */}

            <div>
              <label
                htmlFor="marketplace-max-price"
                className={labelClass}
              >
                Max price (NZD)
              </label>

              <input
                id="marketplace-max-price"
                type="number"
                min={0}
                step={1000}
                value={maxPrice}
                onChange={(event) =>
                  setMaxPrice(event.target.value)
                }
                placeholder="No maximum"
                className={inputClass}
              />
            </div>
          </div>

          {/* ADVANCED FILTER TOGGLE */}

          <button
            type="button"
            onClick={() =>
              setShowAdvanced((previous) => !previous)
            }
            aria-expanded={showAdvanced}
            className="flex w-full items-center justify-between rounded-xl border border-blue-400/20 bg-blue-500/10 px-5 py-4 text-left text-sm font-bold text-blue-200 transition hover:bg-blue-500/15"
          >
            <span>
              Advanced filters
              {filterCount > 0 && (
                <span className="ml-2 rounded-full bg-blue-600 px-2 py-0.5 text-[11px] text-white">
                  {filterCount} active
                </span>
              )}
            </span>

            <span aria-hidden="true">
              {showAdvanced ? "−" : "+"}
            </span>
          </button>

          {showAdvanced && (
            <div className="grid gap-5 rounded-2xl border border-white/10 bg-[#0A1628] p-5 md:grid-cols-2 xl:grid-cols-3">
              {/* YEAR MIN */}

              <div>
                <label
                  htmlFor="marketplace-min-year"
                  className={labelClass}
                >
                  Year from
                </label>

                <select
                  id="marketplace-min-year"
                  value={minYear}
                  onChange={(event) =>
                    setMinYear(event.target.value)
                  }
                  className={inputClass}
                >
                  <option value="">Any year</option>

                  {yearOptions.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </div>

              {/* YEAR MAX */}

              <div>
                <label
                  htmlFor="marketplace-max-year"
                  className={labelClass}
                >
                  Year to
                </label>

                <select
                  id="marketplace-max-year"
                  value={maxYear}
                  onChange={(event) =>
                    setMaxYear(event.target.value)
                  }
                  className={inputClass}
                >
                  <option value="">Any year</option>

                  {yearOptions.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </div>

              {/* LOCATION */}

              <div>
                <label
                  htmlFor="marketplace-location"
                  className={labelClass}
                >
                  Location
                </label>

                <select
                  id="marketplace-location"
                  value={location}
                  onChange={(event) =>
                    setLocation(event.target.value)
                  }
                  className={inputClass}
                >
                  <option value="">All New Zealand</option>

                  {locations.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
              </div>

              {/* MILEAGE MIN */}

              <div>
                <label
                  htmlFor="marketplace-min-mileage"
                  className={labelClass}
                >
                  Min mileage (km)
                </label>

                <input
                  id="marketplace-min-mileage"
                  type="number"
                  min={0}
                  step={1000}
                  value={minMileage}
                  onChange={(event) =>
                    setMinMileage(event.target.value)
                  }
                  placeholder="No minimum"
                  className={inputClass}
                />
              </div>

              {/* MILEAGE MAX */}

              <div>
                <label
                  htmlFor="marketplace-max-mileage"
                  className={labelClass}
                >
                  Max mileage (km)
                </label>

                <input
                  id="marketplace-max-mileage"
                  type="number"
                  min={0}
                  step={1000}
                  value={maxMileage}
                  onChange={(event) =>
                    setMaxMileage(event.target.value)
                  }
                  placeholder="No maximum"
                  className={inputClass}
                />
              </div>

              {/* VEHICLE SPECIFICATIONS V2 */}
              {(
                [
                  ["body_type", "Body type"],
                  ["fuel_type", "Fuel type"],
                  ["transmission", "Transmission"],
                  ["drivetrain", "Drivetrain"],
                  ["condition", "Condition"],
                ] as const
              ).map(([field, label]) => (
                <div key={field}>
                  <label htmlFor={`marketplace-${field}`} className={labelClass}>
                    {label}
                  </label>
                  <select
                    id={`marketplace-${field}`}
                    value={specFilters[field]}
                    onChange={(event) => setSpecFilter(field, event.target.value)}
                    className={inputClass}
                  >
                    <option value="">Any {label.toLowerCase()}</option>
                    {SPEC_OPTIONS[field].map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}

          {catalogueError && (
            <p
              role="status"
              className="text-xs text-amber-300"
            >
              Manufacturer catalogue unavailable.
              Showing manufacturers from current listings.
            </p>
          )}

          {invalidRange && (
            <p
              role="alert"
              className="rounded-xl border border-amber-400/20 bg-amber-400/10 p-4 text-sm text-amber-200"
            >
              A minimum value is greater than its maximum.
              Adjust the range to see matching vehicles.
            </p>
          )}

          {/* RESULTS SUMMARY */}

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6">
            <div>
              <p className="text-lg font-black text-white">
                {filteredCars.length}{" "}
                {filteredCars.length === 1
                  ? "vehicle found"
                  : "vehicles found"}
              </p>

              <p className="mt-1 text-xs text-slate-400">
                Filters update the listings instantly
              </p>
            </div>

            <button
              type="button"
              onClick={clearFilters}
              className="rounded-xl border border-white/15 px-5 py-3 text-sm font-bold text-slate-200 transition hover:bg-white/10"
            >
              Reset all filters
            </button>
          </div>
          </div>
        </div>
      </div>

      {/* SORT BAR */}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-xl font-semibold tracking-tight text-white">
            Explore vehicles
          </h3>

          <p className="mt-1 text-sm text-slate-400" aria-live="polite">
            {filteredCars.length} of {cars.length} listings
          </p>
        </div>

        <label className="flex items-center gap-3 text-sm font-medium text-slate-400">
          Sort by

          <select
            value={sort}
            onChange={(event) =>
              setSort(event.target.value as SortOption)
            }
            className="min-h-11 rounded-xl border border-white/10 bg-[#0d1626] px-4 py-2.5 text-sm font-semibold text-white outline-none focus:border-blue-500"
          >
            <option value="recent">
              Recently added
            </option>

            <option value="price-low">
              Price: Low to high
            </option>

            <option value="price-high">
              Price: High to low
            </option>

            <option value="year-new">
              Newest vehicle year
            </option>

            <option value="year-old">
              Oldest vehicle year
            </option>

            <option value="mileage-low">
              Lowest mileage
            </option>

            <option value="mileage-high">
              Highest mileage
            </option>
          </select>
        </label>
      </div>

      {/* RESULTS GRID */}

      {filteredCars.length > 0 ? (
        <>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredCars.slice(0, visibleCount).map((car) => (
              <VehicleCard key={car.id} car={car} />
            ))}
          </div>
          {filteredCars.length > visibleCount && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                className="revv-glass min-h-12 rounded-full px-6 text-sm font-semibold text-white transition hover:border-blue-400/50 hover:bg-blue-500/10"
              >
                Show more vehicles ({filteredCars.length - visibleCount} more)
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="revv-card rounded-3xl px-6 py-16 text-center">
          <div
            className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] text-slate-400"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M11 4a7 7 0 105.2 11.7L20 20M11 4a7 7 0 017 7" /></svg>
          </div>

          <h3 className="mt-6 text-2xl font-semibold text-white">
            No matching vehicles
          </h3>

          <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-slate-400">
            {cars.length === 0
              ? "There aren't any vehicles to display yet."
              : "Try adjusting your make, model, price, year, mileage, location or vehicle specifications filters."}
          </p>

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="revv-btn-primary mt-6 rounded-xl px-6 py-3 text-sm font-semibold text-white"
            >
              Clear all filters
            </button>
          )}
        </div>
      )}
    </div>
  );
}
