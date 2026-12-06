import { API_ORIGIN } from "@/lib/server-config";
import type { Metadata } from "next";
import Link from "next/link";
import { demoLabel } from "@/lib/demo";
import RepaymentEstimate from "@/components/RepaymentEstimate";
import ReportListingButton from "@/components/ReportListingButton";
import { notFound } from "next/navigation";
import ContactSellerButton from "@/components/ContactSellerButton";
import VehicleDealActions from "@/components/VehicleDealActions";
import ListingAI from "@/components/ListingAI";

import {
  VehicleGallery,
  type Car,
  type VehiclePhoto,
} from "@/components/CarSearch";

const API_URL = API_ORIGIN;

type PageProps = {
  params: Promise<{ id: string }>;
};

type DetailedCar = Car & {
  dealer?: { business_name: string; region: string; verified: boolean } | null;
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
  wof_expiry?: string | null;
  registration_expiry?: string | null;
};

type Specification = {
  label: string;
  value: string | number;
};

function isPresent(
  value: string | number | null | undefined
): value is string | number {
  return (
    value !== null &&
    value !== undefined &&
    String(value).trim().length > 0
  );
}

function formatDate(
  value: string | null | undefined
): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return new Intl.DateTimeFormat("en-NZ", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

async function getVehicle(
  id: string
): Promise<{
  car: DetailedCar;
  images: VehiclePhoto[];
} | null> {
  const carResponse = await fetch(
    `${API_URL}/api/v1/cars/${id}`,
    {
      cache: "no-store",
    }
  );

  if (carResponse.status === 404) {
    return null;
  }

  if (!carResponse.ok) {
    throw new Error("Failed to load vehicle");
  }

  const car: DetailedCar = await carResponse.json();

  const imageResponse = await fetch(
    `${API_URL}/api/v1/cars/${id}/images`,
    {
      cache: "no-store",
    }
  );

  if (!imageResponse.ok) {
    throw new Error("Failed to load vehicle photos");
  }

  const imageData: {
    images: VehiclePhoto[];
  } = await imageResponse.json();

  return {
    car,
    images: imageData.images,
  };
}

type SimilarCar = {
  id: number;
  title: string;
  price_nzd: number;
  mileage_km: number;
  location: string;
  is_demo: boolean;
  score: number;
  photo_url: string | null;
  listing_url: string;
};

async function getSimilar(id: string): Promise<SimilarCar[]> {
  try {
    const response = await fetch(`${API_URL}/api/v1/recommendations/similar/${id}?limit=4`, { cache: "no-store" });
    if (!response.ok) return [];
    const data: unknown = await response.json();
    return data && typeof data === "object" && "similar" in data && Array.isArray(data.similar)
      ? (data.similar as SimilarCar[])
      : [];
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return { title: "Vehicle | REVV" };
  try {
    const response = await fetch(`${API_URL}/api/v1/cars/${id}`, { cache: "no-store" });
    if (!response.ok) return { title: "Vehicle not found | REVV" };
    const car: DetailedCar = await response.json();
    const model = demoLabel(car.model);
    const name = `${car.year} ${car.make} ${model.clean}`;
    return {
      title: `${name}${model.isDemo ? " (demo)" : ""} | REVV`,
      description: `${name} in ${car.location}, listed on REVV for $${car.price_nzd.toLocaleString("en-NZ")}.`,
    };
  } catch {
    return { title: "Vehicle | REVV" };
  }
}

export default async function CarDetailsPage({
  params,
}: PageProps) {
  const { id } = await params;

  if (!/^\d+$/.test(id)) {
    notFound();
  }

  const [result, similar] = await Promise.all([getVehicle(id), getSimilar(id)]);

  if (!result) {
    notFound();
  }

  const { car, images } = result;

  const model = demoLabel(car.model);
  const variant = demoLabel(car.variant);
  const isDemo = model.isDemo || variant.isDemo;
  const title = `${car.year} ${car.make} ${model.clean}`;

  const price = new Intl.NumberFormat("en-NZ", {
    style: "currency",
    currency: "NZD",
    maximumFractionDigits: 0,
  }).format(car.price_nzd);

  const specifications: Specification[] = [
    {
      label: "Make",
      value: car.make,
    },
    {
      label: "Model",
      value: model.clean,
    },
    {
      label: "Year",
      value: car.year,
    },
    {
      label: "Mileage",
      value: `${car.mileage_km.toLocaleString("en-NZ")} km`,
    },
    {
      label: "Location",
      value: car.location,
    },
    {
      label: "Variant / Trim",
      value: car.variant ? variant.clean : "",
    },
    {
      label: "Body Type",
      value: car.body_type ?? "",
    },
    {
      label: "Exterior Colour",
      value: car.exterior_colour ?? "",
    },
    {
      label: "Seats",
      value: car.seats ?? "",
    },
    {
      label: "Fuel Type",
      value: car.fuel_type ?? "",
    },
    {
      label: "Transmission",
      value: car.transmission ?? "",
    },
    {
      label: "Drivetrain",
      value: car.drivetrain ?? "",
    },
    {
      label: "Engine",
      value: car.engine_cc
        ? `${car.engine_cc.toLocaleString("en-NZ")} cc`
        : "",
    },
    {
      label: "Condition",
      value: car.condition ?? "",
    },
    {
      label: "Vehicle Origin",
      value: car.vehicle_origin ?? "",
    },
    {
      label: "WOF Expiry",
      value: formatDate(car.wof_expiry) ?? "",
    },
    {
      label: "Registration Expiry",
      value: formatDate(car.registration_expiry) ?? "",
    },
  ].filter((item) => isPresent(item.value));

  const summary = [
    {
      label: "Year",
      value: String(car.year),
    },
    {
      label: "Mileage",
      value: `${car.mileage_km.toLocaleString("en-NZ")} km`,
    },
    {
      label: "Location",
      value: car.location,
    },
    {
      label: "Fuel",
      value: car.fuel_type,
    },
    {
      label: "Transmission",
      value: car.transmission,
    },
  ].filter((item) => isPresent(item.value));

  return (
    <main className="min-h-screen text-white">
      <div className="mx-auto max-w-6xl px-5 py-10 sm:px-6">
        {/* BACK NAVIGATION */}

        <Link
          href="/#explore"
          className="text-sm font-semibold text-blue-300 transition hover:text-white"
        >
          ← Back to vehicles
        </Link>

        {/* VEHICLE HEADING */}

        <header className="mt-8 flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <p className="revv-eyebrow">REVV / Vehicle details</p>
              {isDemo && <span className="revv-demo-badge">DEMO — NOT FOR SALE</span>}
            </div>

            <h1 className="text-3xl font-semibold tracking-[-0.035em] sm:text-4xl lg:text-5xl">
              {title}
            </h1>

            {car.variant && (
              <p className="mt-3 text-lg font-medium text-blue-200/90">
                {variant.clean}
              </p>
            )}

            <p className="mt-3 flex items-center gap-2 text-sm text-slate-400">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.5A7 7 0 0119 9.5C19 14.9 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
              {car.location}, New Zealand
            </p>
          </div>

          {/* Below lg the price card follows the photos directly, so this would repeat it. */}
          <div className="revv-glass hidden rounded-2xl px-6 py-4 text-right lg:block">
            <p className="text-xs text-slate-400">Asking price</p>
            <p className="revv-price tabular text-3xl font-semibold tracking-tight sm:text-4xl">{price}</p>
            {isDemo && <p className="mt-1 text-[11px] font-semibold text-amber-300">Demonstration only — not for sale</p>}
          </div>
        </header>

        {/* MAIN LAYOUT */}

        {/* Phones: photos, then price and actions, then the details (the left column
            dissolves into the grid with display: contents so items can be reordered). */}
        <div className="mt-9 grid items-start gap-8 lg:grid-cols-3">
          <div className="contents lg:col-span-2 lg:block lg:space-y-8">
            {/* VEHICLE PHOTO GALLERY */}

            <div className="order-1 min-w-0">
              <VehicleGallery
                images={images}
                title={title}
                bodyType={car.body_type}
                make={car.make}
              />
            </div>

            {/* VEHICLE SPECIFICATIONS */}

            <section className="order-3 rounded-3xl border border-white/10 bg-[#0E1A2C] p-6 shadow-xl sm:p-8">
              <div className="mb-7">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-400">
                  VEHICLE PROFILE
                </p>

                <h2 className="mt-2 text-2xl font-black tracking-tight">
                  Vehicle Specifications
                </h2>

                <p className="mt-2 text-sm text-slate-400">
                  Details provided for this vehicle.
                </p>
              </div>

              <dl className="grid grid-cols-2 gap-x-5 gap-y-6 sm:grid-cols-3">
                {specifications.map(({ label, value }) => (
                  <div
                    key={label}
                    className="min-w-0 border-t border-white/10 pt-4"
                  >
                    <dt className="text-xs font-medium text-slate-400">
                      {label}
                    </dt>

                    <dd className="mt-2 break-words text-sm font-bold text-white sm:text-base">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>

            {/* SELLER DESCRIPTION */}

            {car.description?.trim() && (
              <section className="order-3 rounded-3xl border border-white/10 bg-[#0E1A2C] p-6 shadow-xl sm:p-8">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-400">
                  MORE ABOUT THIS VEHICLE
                </p>

                <h2 className="mt-2 text-2xl font-black tracking-tight">
                  Seller Description
                </h2>

                <p className="mt-5 whitespace-pre-wrap break-words text-sm leading-7 text-slate-300 sm:text-base">
                  {car.description}
                </p>
              </section>
            )}

            {/* SIMILAR CARS — same transparent scoring as the Smart Car Finder */}
            <ListingAI vehicleId={car.id} isDemo={isDemo} />

            {similar.length > 0 && (
              <section className="revv-card order-3 rounded-3xl p-6 sm:p-8" aria-labelledby="similar-heading">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="revv-eyebrow">You might also like</p>
                    <h2 id="similar-heading" className="mt-2 text-2xl font-semibold tracking-tight">Similar cars</h2>
                  </div>
                  <Link href="/ai-car-finder" className="text-xs font-semibold text-blue-300 hover:text-white">Refine in Smart Car Finder ↗</Link>
                </div>
                <ul className="mt-6 grid gap-4 sm:grid-cols-2">
                  {similar.map((item) => {
                    const label = demoLabel(item.title);
                    return (
                      <li key={item.id}>
                        <Link href={item.listing_url} className="group flex gap-4 rounded-2xl border border-white/10 p-3 transition hover:border-blue-400/40 hover:bg-white/[0.03]">
                          <span className="relative h-20 w-28 flex-none overflow-hidden rounded-xl bg-[#0b1423]">
                            {item.photo_url && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={item.photo_url} alt="" loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="line-clamp-2 text-sm font-semibold text-white">{label.clean}</span>
                            <span className="revv-price tabular mt-1 block text-base font-semibold">
                              {new Intl.NumberFormat("en-NZ", { style: "currency", currency: "NZD", maximumFractionDigits: 0 }).format(item.price_nzd)}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-slate-400">
                              {item.mileage_km.toLocaleString("en-NZ")} km · {item.location} · {Math.round(item.score)}% fit
                            </span>
                            {item.is_demo && <span className="revv-demo-badge mt-1.5 !px-2 !py-0.5 !text-[9px]">DEMO — NOT FOR SALE</span>}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-4 text-[11px] leading-5 text-slate-400">
                  Matched on price band, model, body, fuel, transmission and year from listing data. Fit is not a quality judgement.
                </p>
              </section>
            )}
          </div>

          {/* RIGHT SIDEBAR */}

          <aside className="order-2 lg:sticky lg:top-24 lg:order-none">
            <div className="revv-card rounded-3xl p-6 sm:p-7">
              {/* ASKING PRICE */}

              <p className="text-sm font-medium text-slate-400">
                Asking Price
              </p>

              <p className="mt-2 break-words text-4xl font-black tracking-tight text-blue-300">
                {price}
              </p>
              {isDemo && <p className="mt-2 text-xs font-semibold text-amber-300">Demonstration listing — not for sale</p>}

              {/* VEHICLE SUMMARY */}

              <dl className="mt-7 space-y-4 border-t border-white/10 pt-6">
                {summary.map(({ label, value }) => (
                  <div
                    key={label}
                    className="flex justify-between gap-4 text-sm"
                  >
                    <dt className="text-slate-400">
                      {label}
                    </dt>

                    <dd className="text-right font-semibold text-white">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>

              {car.dealer?.verified && (
                <p className="mt-6 flex flex-wrap items-center gap-2 text-sm text-slate-300">
                  <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-1 text-xs font-semibold text-emerald-200">
                    ✓ Verified dealer
                  </span>
                  {car.dealer.business_name} · {car.dealer.region}
                </p>
              )}

              {/* CONTACT SELLER — WORKING COMPONENT */}

              <div className="mt-8 border-t border-white/10 pt-6">
  <VehicleDealActions
    vehicleId={car.id}
    askingPrice={car.price_nzd}
  />
</div>

<div className="mt-5">
  <ContactSellerButton vehicleId={car.id} />
</div>
              {!isDemo && <RepaymentEstimate price={car.price_nzd} />}
              <ReportListingButton vehicleId={car.id} />

              {/* BROWSE MORE CARS */}

              <Link
                href="/#explore"
                className="mt-5 block rounded-xl border border-white/15 px-5 py-4 text-center font-bold transition hover:bg-white/5"
              >
                Browse More Cars
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
}
