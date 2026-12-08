import { API_ORIGIN } from "@/lib/server-config";
import { unstable_rethrow } from "next/navigation";
import HeroScroll from "@/components/hero3d/HeroScroll";

import Link from "next/link";
import CarSearch, {
  type Car,
  type VehiclePhoto,
} from "@/components/CarSearch";

const API_URL = API_ORIGIN;

type MarketplaceResult = {
  cars: Car[];
  error: boolean;
};

async function getCars(): Promise<MarketplaceResult> {
  try {
    const response = await fetch(`${API_URL}/api/v1/cars`, {
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`Vehicle API error: ${response.status}`);
    }

    const result: unknown = await response.json();

    if (
      !result ||
      typeof result !== "object" ||
      !("data" in result) ||
      !Array.isArray(result.data)
    ) {
      throw new Error("Unexpected vehicle API response");
    }

    // Photos arrive embedded in the list response: one request, not one per car.
    const cars = (result.data as Car[]).map((car) => ({
      ...car,
      images: Array.isArray(car.images) ? (car.images as VehiclePhoto[]) : [],
    }));

    return { cars, error: false };
  } catch (error) {
    unstable_rethrow(error); // Next's request-time signals are not failures
    console.error("REVV marketplace error:", error);

    return { cars: [], error: true };
  }
}

function SectionLabel({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <p className="revv-eyebrow">{children}</p>
  );
}

export default async function Home() {
  const { cars, error } = await getCars();

  const locations = new Set(
    cars
      .map((car) => car.location.trim().toLowerCase())
      .filter(Boolean)
  );

  return (
    <main className="min-h-screen text-white">

      {/* HERO — SCROLL-SCRUBBED GARAGE SEQUENCE (scripts/hero-render/render_garage.py) */}
      <HeroScroll
        vehicleCount={error ? null : cars.length}
        locationCount={error ? null : locations.size}
      />

      {/* MARKETPLACE */}
      <section id="explore" className="relative scroll-mt-20 px-6 py-24 sm:px-8">
        <div className="revv-grid-bg pointer-events-none absolute inset-x-0 top-0 h-[520px]" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
            <div>
              <SectionLabel>The REVV marketplace</SectionLabel>
              <h2 className="mt-4 text-4xl font-semibold tracking-[-0.04em] md:text-6xl">
                <span className="revv-gradient-text">Every car, side by side.</span>
              </h2>
              <p className="mt-4 max-w-2xl leading-7 text-slate-400">
                From everyday runabouts to performance machines, browse vehicles
                advertised across New Zealand with real photos and full specs.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {!error && (
                <span className="revv-glass rounded-full px-4 py-2 text-sm text-slate-300">
                  <span className="font-mono font-semibold text-white">{cars.length}</span> vehicles live
                </span>
              )}
              <Link
                href="/ai-car-finder"
                className="revv-btn-primary inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold"
              >
                Match me with a car <span aria-hidden="true">↗</span>
              </Link>
            </div>
          </div>

          {error ? (
            <div role="alert" className="rounded-2xl border border-amber-400/30 bg-amber-400/10 p-8 text-amber-100">
              <h3 className="text-xl font-bold">Marketplace temporarily unavailable</h3>
              <p className="mt-3 text-sm">
                We couldn’t connect to REVV’s vehicle service. Check the backend and refresh.
              </p>
            </div>
          ) : (
            <CarSearch cars={cars} />
          )}

          <p className="mt-10 text-xs text-slate-400">
            REVV is currently in development. Listings are for demonstration and testing.
            Independently verify vehicle details before purchase.
          </p>
        </div>
      </section>

      {/* SMART CAR FINDER — AVAILABLE NOW */}
      <section id="intelligence" className="relative overflow-hidden border-y border-white/[0.06] bg-[#050a13] px-6 py-24 sm:px-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-blue-600/20 blur-[120px]" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 left-1/4 h-[420px] w-[420px] rounded-full bg-cyan-500/10 blur-[120px]" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-14 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <SectionLabel>Smart Car Finder · available now</SectionLabel>
            <h2 className="mt-5 text-4xl font-semibold tracking-[-0.04em] md:text-6xl">
              Describe it.
              <span className="block revv-gradient-text">We’ll find the fit.</span>
            </h2>
            <p className="mt-6 max-w-xl leading-8 text-slate-400">
              Tell REVV what you need in plain words. The finder reads your budget,
              body style, fuel and must-haves, ranks real listings, and shows exactly
              why each car matches, and what it can’t verify.
            </p>
            <ul className="mt-8 grid gap-3 text-sm text-slate-300 sm:grid-cols-2">
              {[
                "Explains every score, line by line",
                "Hard limits are never silently relaxed",
                "Typos and NZ phrasing understood",
                "Free, private and no account needed",
              ].map((item) => (
                <li key={item} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-cyan-400/15 text-[11px] text-cyan-300" aria-hidden="true">✓</span>
                  {item}
                </li>
              ))}
            </ul>
            <Link href="/ai-car-finder" className="revv-btn-primary mt-10 inline-flex min-h-12 items-center gap-3 rounded-xl px-6 text-sm font-semibold">
              Try the Smart Car Finder <span aria-hidden="true">↗</span>
            </Link>
          </div>

          {/* Illustrative preview of the finder's real output format. */}
          <div className="revv-glass relative rounded-3xl p-5 shadow-2xl shadow-black/40 sm:p-7" aria-hidden="true">
            <div className="rounded-2xl border border-white/10 bg-[#0b1526] p-4 text-sm text-slate-300">
              “Family SUV around 45k, no diesel, 2019 or newer”
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              {["Budget · NZ$45,000", "Body · SUV", "Year · 2019+", "Priority · Family"].map((chip) => (
                <span key={chip} className="rounded-lg border border-blue-400/30 bg-blue-500/10 px-2.5 py-1.5 text-blue-100">{chip}</span>
              ))}
              <span className="rounded-lg border border-amber-300/30 bg-amber-400/10 px-2.5 py-1.5 text-amber-100">Exclude · Diesel?</span>
            </div>
            <div className="mt-5 flex items-center gap-5 rounded-2xl border border-white/10 bg-[#0b1526] p-4">
              <svg viewBox="0 0 64 64" className="h-16 w-16 flex-none -rotate-90">
                <circle cx="32" cy="32" r="27" fill="none" stroke="#1e2b44" strokeWidth="6" />
                <circle cx="32" cy="32" r="27" fill="none" stroke="url(#revv-ring)" strokeWidth="6" strokeLinecap="round" strokeDasharray="169.6" strokeDashoffset="0" />
                <defs><linearGradient id="revv-ring"><stop offset="0" stopColor="#3d7bff" /><stop offset="1" stopColor="#22d3ee" /></linearGradient></defs>
              </svg>
              <div className="min-w-0">
                <p className="font-semibold text-white">Example match · SUV · Petrol · AWD</p>
                <p className="mt-1 text-xs text-slate-400">Within budget · Year met · 5 seats listed</p>
                <p className="mt-1 text-xs text-slate-400">Reliability: not verifiable from listing data</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* WHY REVV */}
      <section className="px-6 py-24 sm:px-8">
        <div className="mx-auto max-w-7xl">
          <SectionLabel>The REVV experience</SectionLabel>
          <h2 className="mt-5 max-w-3xl text-4xl font-semibold tracking-[-0.04em] md:text-5xl">
            A better way to <span className="revv-gradient-text">move forward.</span>
          </h2>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              { icon: "M3 13l2-5a2 2 0 012-1h10a2 2 0 012 1l2 5v5h-3m-12 0H3v-5m3 5a2 2 0 104 0m4 0a2 2 0 104 0M3 13h18", title: "Discover", description: "Explore real listings, filter by what matters and compare up to three cars side by side." },
              { icon: "M4 7h3l2-3h6l2 3h3v12H4zM12 17a4 4 0 100-8 4 4 0 000 8z", title: "List with ease", description: "Create a listing, upload photos and manage everything you sell from Seller Studio." },
              { icon: "M12 3l2.5 5.5L20 11l-5.5 2.5L12 19l-2.5-5.5L4 11l5.5-2.5z", title: "Smarter decisions", description: "Transparent matching that shows its working, flags unknowns and never invents claims." },
            ].map((feature) => (
              <div key={feature.title} className="revv-card revv-card-hover rounded-2xl p-8">
                <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-blue-400/25 bg-blue-500/10 text-blue-300" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round"><path d={feature.icon} /></svg>
                </span>
                <h3 className="mt-7 text-xl font-semibold">{feature.title}</h3>
                <p className="mt-4 text-sm leading-7 text-slate-400">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* DEALERSHIP PLATFORM + ROADMAP */}
      <section id="dealer-platform" className="border-t border-white/[0.06] px-6 py-24 sm:px-8">
        <div className="mx-auto grid max-w-7xl items-start gap-12 lg:grid-cols-2">
          <div>
            <SectionLabel>REVV for dealerships</SectionLabel>
            <h2 className="mt-5 text-4xl font-semibold leading-tight tracking-[-0.04em] md:text-5xl">
              Built for the <span className="block revv-gradient-text">automotive business.</span>
            </h2>
            <p className="mt-6 text-base leading-8 text-slate-400">
              From independent dealers to automotive groups, REVV is being designed to
              make inventory management and selling more efficient.
            </p>
            <Link href="/login" className="revv-glass mt-8 inline-flex min-h-12 items-center rounded-xl px-6 text-sm font-semibold text-white transition hover:bg-white/10">
              Access your account →
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { title: "Inventory", description: "Organise vehicle listings and photos.", status: "Available", live: true },
              { title: "AI valuations", description: "NZ price estimates with clear confidence ranges.", status: "Coming later", live: false },
              { title: "Customer enquiries", description: "Manage buyer interest and follow-ups.", status: "Planned", live: false },
              { title: "Business insights", description: "Track real inventory and sales performance.", status: "Planned", live: false },
            ].map((feature) => (
              <div key={feature.title} className="revv-card rounded-2xl p-6">
                <span className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-[11px] font-medium ${feature.live ? "bg-emerald-400/10 text-emerald-300" : "bg-white/5 text-slate-400"}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${feature.live ? "bg-emerald-400" : "bg-slate-500"}`} aria-hidden="true" />
                  {feature.status}
                </span>
                <h3 className="mt-5 text-lg font-semibold">{feature.title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-400">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="px-6 pb-24 sm:px-8">
        <div className="relative mx-auto max-w-7xl overflow-hidden rounded-3xl border border-blue-400/20 bg-gradient-to-br from-[#1d3f9a] via-[#1a3176] to-[#0b1a3d] px-8 py-14 sm:px-14">
          <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-80 w-80 rounded-full bg-cyan-400/20 blur-3xl" />
          <div className="relative flex flex-wrap items-center justify-between gap-8">
            <div>
              <h2 className="text-3xl font-semibold tracking-[-0.03em] md:text-4xl">Your next drive starts here.</h2>
              <p className="mt-3 text-sm text-blue-100/80">Discover vehicles or start selling with REVV.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <a href="#explore" className="rounded-xl bg-white px-6 py-3.5 font-semibold text-[#0b1a3d] transition hover:bg-blue-50">Explore cars</a>
              <Link href="/sell" className="rounded-xl border border-white/40 px-6 py-3.5 font-semibold text-white transition hover:bg-white/10">Sell your vehicle</Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
