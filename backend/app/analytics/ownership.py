"""Total cost of ownership ESTIMATE for a listed car (rules only, no model).

Deterministic and explainable: every line shows the assumption behind it, and
the buyer can change kilometres per year and years of ownership. It is a rough
planning figure, not a quote: fuel use is estimated from body type, engine size
and fuel type (REVV doesn't record real-world economy), insurance and servicing
are broad bands, and depreciation uses a typical NZ used-car curve.

The assumed prices below are approximate NZ figures for December 2026; update
them here when fuel, RUC or licensing rates change.
"""

from dataclasses import dataclass
from datetime import date

PETROL_NZD_PER_L = 2.75
DIESEL_NZD_PER_L = 2.05
ELECTRICITY_NZD_PER_KWH = 0.32       # home charging, mixed with some public charging
RUC_NZD_PER_1000KM = {"Diesel": 76.0, "Electric": 76.0, "Plug-in Hybrid": 38.0}
LICENSING_NZD_PER_YEAR = {"Petrol": 120.0, "Hybrid": 120.0, "Plug-in Hybrid": 120.0, "Diesel": 170.0, "Electric": 120.0}
WOF_NZD = 75.0
TYRES_NZD_PER_KM = 0.012
DEPRECIATION_PER_YEAR = 0.12         # typical used-car value loss per year
INSURANCE_RATE = 0.035               # comprehensive, share of value per year
INSURANCE_MIN, INSURANCE_MAX = 650.0, 2600.0

BASE_L_PER_100KM = {
    "Hatchback": 6.4, "Sedan": 7.0, "Wagon": 7.4, "Coupe": 8.4, "Convertible": 8.4,
    "SUV": 8.8, "Ute": 9.8, "Van": 10.2,
}
BASE_KWH_PER_100KM = {"Hatchback": 15.5, "Sedan": 16.0, "Wagon": 17.0, "SUV": 19.0, "Ute": 23.0, "Van": 23.0}

KM_CHOICES = range(2_000, 60_001)
YEARS_CHOICES = (1, 2, 3, 4, 5)


@dataclass(frozen=True)
class Car:
    year: int
    price_nzd: int
    mileage_km: int
    fuel_type: str | None
    body_type: str | None
    engine_cc: int | None


def _litres_per_100km(car: Car) -> float:
    base = BASE_L_PER_100KM.get(car.body_type or "", 8.0)
    if car.engine_cc:
        base += (car.engine_cc - 1800) / 1000 * 1.3
    base = min(16.0, max(4.5, base))
    fuel = car.fuel_type or "Petrol"
    if fuel == "Hybrid":
        base *= 0.65
    elif fuel == "Diesel":
        base *= 0.85
    return round(base, 1)


def _servicing(car: Car, age: int, km_per_year: int) -> float:
    base = 380.0 if car.fuel_type == "Electric" else 520.0
    if age > 8:
        base += 260
    if car.mileage_km > 150_000:
        base += 220
    return base * max(0.6, km_per_year / 14_000)


def estimate(car: Car, km_per_year: int, years: int, today: date | None = None) -> dict:
    today = today or date.today()
    fuel = car.fuel_type or "Petrol"
    age = max(0, today.year - car.year)
    km_total = km_per_year * years
    assumptions: list[str] = []
    lines: dict[str, float] = {}

    if fuel == "Electric":
        kwh = BASE_KWH_PER_100KM.get(car.body_type or "", 17.5)
        lines["energy"] = km_total / 100 * kwh * ELECTRICITY_NZD_PER_KWH
        assumptions.append(f"Electricity: about {kwh} kWh per 100 km at ${ELECTRICITY_NZD_PER_KWH:.2f} per kWh (estimated from body type).")
        usage = {"unit": "kWh/100km", "value": kwh}
    elif fuel == "Plug-in Hybrid":
        litres = _litres_per_100km(Car(car.year, car.price_nzd, car.mileage_km, "Hybrid", car.body_type, car.engine_cc))
        kwh = BASE_KWH_PER_100KM.get(car.body_type or "", 17.5)
        # Assume about half the kilometres are driven on charge.
        lines["energy"] = km_total / 2 / 100 * kwh * ELECTRICITY_NZD_PER_KWH + km_total / 2 / 100 * litres * PETROL_NZD_PER_L
        assumptions.append(f"Plug-in hybrid: half the distance on charge (~{kwh} kWh/100 km), half on petrol (~{litres} L/100 km).")
        usage = {"unit": "L/100km on petrol", "value": litres}
    else:
        litres = _litres_per_100km(car)
        price = DIESEL_NZD_PER_L if fuel == "Diesel" else PETROL_NZD_PER_L
        lines["energy"] = km_total / 100 * litres * price
        assumptions.append(
            f"{'Diesel' if fuel == 'Diesel' else 'Petrol'}: about {litres} L per 100 km at ${price:.2f} per litre "
            f"(estimated from {'body type and engine size' if car.engine_cc else 'body type'}; REVV doesn't record real economy)."
        )
        usage = {"unit": "L/100km", "value": litres}

    if fuel in RUC_NZD_PER_1000KM:
        rate = RUC_NZD_PER_1000KM[fuel]
        lines["road_user_charges"] = km_total / 1000 * rate
        assumptions.append(f"Road user charges: ${rate:.0f} per 1,000 km for {fuel.lower()} vehicles.")
    lines["licensing"] = LICENSING_NZD_PER_YEAR.get(fuel, 120.0) * years
    lines["wof"] = WOF_NZD * years * (2 if car.year < 2000 else 1)
    lines["servicing"] = sum(_servicing(car, age + offset, km_per_year) for offset in range(years))
    lines["tyres"] = km_total * TYRES_NZD_PER_KM

    insurance, value = 0.0, float(car.price_nzd)
    for _ in range(years):
        insurance += min(INSURANCE_MAX, max(INSURANCE_MIN, value * INSURANCE_RATE))
        value *= 1 - DEPRECIATION_PER_YEAR
    lines["insurance"] = insurance
    lines["depreciation"] = car.price_nzd - value
    assumptions += [
        f"Licensing (rego): about ${LICENSING_NZD_PER_YEAR.get(fuel, 120.0):.0f} a year; WOF ${WOF_NZD:.0f} per inspection.",
        "Servicing: a broad band by fuel type, age and kilometres. Real costs depend on the car's history.",
        f"Insurance: about {INSURANCE_RATE * 100:.1f}% of the car's value a year (comprehensive), between ${INSURANCE_MIN:.0f} and ${INSURANCE_MAX:,.0f}. Get a real quote.",
        f"Depreciation: about {DEPRECIATION_PER_YEAR * 100:.0f}% of value a year, from the asking price.",
        "Excludes finance costs, parking, tolls, repairs and accessories.",
    ]

    labels = {
        "energy": "Fuel / charging", "road_user_charges": "Road user charges", "licensing": "Licensing (rego)",
        "wof": "WOF", "servicing": "Servicing", "tyres": "Tyres", "insurance": "Insurance", "depreciation": "Depreciation",
    }
    total = sum(lines.values())
    running = total - lines["depreciation"]
    return {
        "estimate": True,
        "km_per_year": km_per_year,
        "years": years,
        "energy_use": usage,
        "breakdown": [
            {"key": key, "label": labels[key], "total_nzd": round(amount), "per_year_nzd": round(amount / years)}
            for key, amount in sorted(lines.items(), key=lambda item: -item[1])
        ],
        "total_nzd": round(total),
        "per_year_nzd": round(total / years),
        "per_week_nzd": round(total / years / 52),
        "running_costs_per_year_nzd": round(running / years),
        "cost_per_km_nzd": round(total / km_total, 2) if km_total else None,
        "estimated_value_after_nzd": round(value),
        "assumptions": assumptions,
        "disclaimer": "Rough estimate for planning only, from typical NZ costs. Not a quote or financial advice.",
    }
