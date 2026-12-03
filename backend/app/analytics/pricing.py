"""Price guidance from comparable active REVV listings.

An estimate, never a valuation: it compares asking prices (not sale prices) and
adjusts each comparable for age and kilometres with simple published rules. It
knows nothing about condition, service history, options or damage.

Comparables are found in widening tiers until there are at least MIN_COMPARABLES:
  1. same make and model, within 4 model years;
  2. same make and body type, within 3 model years;
  3. same body type and fuel type, within 3 model years.
With fewer than MIN_COMPARABLES no guidance or price position is given.

Demo listings ("DEMO — NOT FOR SALE") are fictional. A real listing is never
compared against them; a demo listing may be (and the result says so).
"""

from dataclasses import dataclass
from statistics import median

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.recommendations.engine import model_key, public_label

MIN_COMPARABLES = 3
MAX_COMPARABLES = 12
DEPRECIATION_PER_YEAR = 0.08   # asking prices of a model fall ~8% per model year
KM_ADJUSTMENT_PER_10K = 0.015  # ~1.5% per 10,000 km difference
MIN_FACTOR, MAX_FACTOR = 0.6, 1.6
MIN_HALF_WIDTH = 0.04          # the range is at least ±4% around the midpoint

TIERS = {
    1: "same make and model",
    2: "same make and body type",
    3: "same body type and fuel type",
}


@dataclass(frozen=True)
class Listing:
    id: int
    make: str
    model: str
    variant: str | None
    year: int
    mileage_km: int
    price_nzd: int
    body_type: str | None
    fuel_type: str | None
    description: str | None

    @property
    def is_demo(self) -> bool:
        blob = f"{self.model} {self.variant or ''} {self.description or ''}".upper()
        return "DEMO" in blob and "NOT FOR SALE" in blob


def _same(a: str | None, b: str | None) -> bool:
    return bool(a) and bool(b) and a.strip().casefold() == b.strip().casefold()


def tier_of(subject: Listing, other: Listing) -> int | None:
    years = abs(subject.year - other.year)
    if _same(subject.make, other.make) and model_key(subject.model) == model_key(other.model) and years <= 4:
        return 1
    if years > 3:
        return None
    if _same(subject.make, other.make) and _same(subject.body_type, other.body_type):
        return 2
    if _same(subject.body_type, other.body_type) and _same(subject.fuel_type, other.fuel_type):
        return 3
    return None


def adjustment(subject: Listing, other: Listing) -> tuple[float, float]:
    """(year factor, km factor) that move `other`'s price to `subject`'s age and kms."""
    year_factor = (1 + DEPRECIATION_PER_YEAR) ** (subject.year - other.year)
    km_factor = 1 - KM_ADJUSTMENT_PER_10K * (subject.mileage_km - other.mileage_km) / 10_000
    return year_factor, max(0.5, km_factor)


def select_comparables(subject: Listing, pool: list[Listing]) -> tuple[list[tuple[int, Listing]], int | None]:
    """Comparables from the narrowest tier set that reaches MIN_COMPARABLES."""
    candidates = []
    for other in pool:
        if other.id == subject.id or (other.is_demo and not subject.is_demo):
            continue
        tier = tier_of(subject, other)
        if tier is not None:
            candidates.append((tier, other))
    for widest in (1, 2, 3):
        chosen = [item for item in candidates if item[0] <= widest]
        if len(chosen) >= MIN_COMPARABLES:
            chosen.sort(key=lambda item: (item[0], abs(item[1].year - subject.year), abs(item[1].mileage_km - subject.mileage_km), item[1].id))
            return chosen[:MAX_COMPARABLES], widest
    return [item for item in candidates], None


def _round(value: float, step: int = 250) -> int:
    return int(round(value / step) * step)


def _percentile(values: list[float], fraction: float) -> float:
    ordered = sorted(values)
    position = (len(ordered) - 1) * fraction
    low = int(position)
    high = min(low + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)


def money(value: int | float) -> str:
    return f"${int(round(value)):,}"


def guidance(subject: Listing, pool: list[Listing]) -> dict:
    """Suggested price range and position, or available=False with the reason."""
    chosen, tier = select_comparables(subject, pool)
    base = {
        "estimate": True,
        "comparable_count": len(chosen),
        "minimum_comparables": MIN_COMPARABLES,
        "uses_demo_listings": any(other.is_demo for _, other in chosen),
        "disclaimer": (
            "Estimate only, from asking prices of other active REVV listings. It is not a valuation "
            "or a guaranteed sale price, and it does not account for condition, history or options."
        ),
    }
    if tier is None:
        return {
            **base,
            "available": False,
            "reason": (
                f"Only {len(chosen)} comparable active REVV listing{'s' if len(chosen) != 1 else ''} found; "
                f"price guidance needs at least {MIN_COMPARABLES}."
            ),
        }

    adjusted, year_factors, km_factors = [], [], []
    adjusted_by_id = {}
    for _, other in chosen:
        year_factor, km_factor = adjustment(subject, other)
        factor = min(MAX_FACTOR, max(MIN_FACTOR, year_factor * km_factor))
        adjusted.append(other.price_nzd * factor)
        adjusted_by_id[other.id] = _round(other.price_nzd * factor)
        year_factors.append(year_factor)
        km_factors.append(km_factor)
    middle = median(adjusted)
    # Drop extreme outliers (wrong data, very different trims), keeping the minimum count.
    kept = [value for value in adjusted if middle / 2 <= value <= middle * 2]
    if len(kept) >= MIN_COMPARABLES:
        adjusted = kept
        middle = median(adjusted)
    low = min(_percentile(adjusted, 0.25), middle * (1 - MIN_HALF_WIDTH))
    high = max(_percentile(adjusted, 0.75), middle * (1 + MIN_HALF_WIDTH))
    low, mid, high = _round(low), _round(middle), _round(high)

    position = "within"
    if subject.price_nzd < low:
        position = "below"
    elif subject.price_nzd > high:
        position = "above"
    difference_pct = round((subject.price_nzd - mid) / mid * 100, 1) if mid else None

    raw_prices = [other.price_nzd for _, other in chosen]
    mean_year = sum(other.year for _, other in chosen) / len(chosen)
    mean_km = sum(other.mileage_km for _, other in chosen) / len(chosen)
    reasons = [
        f"Based on {len(chosen)} active REVV listing{'s' if len(chosen) != 1 else ''} ({TIERS[tier]}), "
        f"asking {money(min(raw_prices))}–{money(max(raw_prices))} before adjustment.",
    ]
    year_gap = subject.year - mean_year
    if abs(year_gap) >= 0.5:
        direction = "newer" if year_gap > 0 else "older"
        effect = "up" if year_gap > 0 else "down"
        reasons.append(
            f"Your {subject.year} is about {abs(year_gap):.1f} model years {direction} than the comparables on average, "
            f"so their prices were adjusted {effect} (~{int(DEPRECIATION_PER_YEAR * 100)}% per year)."
        )
    km_gap = subject.mileage_km - mean_km
    if abs(km_gap) >= 5_000:
        direction = "more" if km_gap > 0 else "fewer"
        effect = "down" if km_gap > 0 else "up"
        reasons.append(
            f"Your {subject.mileage_km:,} km is about {abs(km_gap):,.0f} km {direction} than their average, "
            f"so prices were adjusted {effect} (~{KM_ADJUSTMENT_PER_10K * 100:.1f}% per 10,000 km)."
        )
    if tier > 1:
        reasons.append("Not enough of the same model is listed, so similar vehicles were used; treat this range loosely.")
    if position == "above":
        reasons.append(f"Your price of {money(subject.price_nzd)} is above this range.")
    elif position == "below":
        reasons.append(f"Your price of {money(subject.price_nzd)} is below this range.")
    else:
        reasons.append(f"Your price of {money(subject.price_nzd)} is within this range.")

    return {
        **base,
        "available": True,
        "basis": TIERS[tier],
        "low_nzd": low,
        "mid_nzd": mid,
        "high_nzd": high,
        "your_price_nzd": subject.price_nzd,
        "your_year": subject.year,
        "your_mileage_km": subject.mileage_km,
        "position": position,
        "difference_pct": difference_pct,
        "reasons": reasons,
        "comparables": [
            {
                "id": other.id,
                "title": f"{other.year} {public_label(other.make)} {public_label(other.model)}",
                "year": other.year,
                "mileage_km": other.mileage_km,
                "price_nzd": other.price_nzd,
                "adjusted_price_nzd": adjusted_by_id[other.id],
                "tier": tier_of_other,
                "is_demo": other.is_demo,
            }
            for tier_of_other, other in chosen
        ],
    }


LISTING_COLUMNS = "id, make, model, variant, year, mileage_km, price_nzd, body_type, fuel_type, description"


def to_listing(row) -> Listing:
    return Listing(**{key: row[key] for key in Listing.__dataclass_fields__})


def active_pool(db: Session) -> list[Listing]:
    """Every active listing (the comparable pool). Bounded for safety."""
    rows = db.execute(
        text(f"SELECT {LISTING_COLUMNS} FROM vehicles WHERE listing_status = 'active' ORDER BY id LIMIT 20000")
    ).mappings().all()
    return [to_listing(row) for row in rows]
