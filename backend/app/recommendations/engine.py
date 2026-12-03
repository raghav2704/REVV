"""Deterministic evidence-based scoring. No make-based quality stereotypes."""

import re
from dataclasses import dataclass
from app.recommendations.schemas import FinderRequest
from app.recommendations.traits import estimate
from app.recommendations.reference import (
    COMPATIBILITY,
    REFERENCE_CONFIDENCE,
    location_matches,
    make_key,
    reference_values,
)

# Changing these changes ranking, not eligibility. Keep versioned with docs/tests.
WEIGHTS = {
    "budget": 3.0,
    "makes": 2.0,
    "models": 2.0,
    "body_type": 2.0,
    "min_year": 1.0,
    "max_mileage": 1.5,
    "fuel_type": 2.0,
    "transmission": 1.5,
    "drivetrain": 1.5,
    "location": 1.0,
    "personal": 2.0,
    "min_seats": 2.0,
}
LABELS = {
    "sporty": "Performance",
    "reliability": "Reliability",
    "efficiency": "Fuel efficiency",
    "luxury": "Comfort/luxury",
    "running_costs": "Running costs",
    "family": "Family practicality",
}


FAMILY_BODY = {"SUV": 1.0, "Wagon": 1.0, "People Mover": 1.0, "Van": 0.95, "Ute": 0.85, "Sedan": 0.8,
               "Hatchback": 0.65, "Coupe": 0.3, "Convertible": 0.25}
FAMILY_BODY_NOTE = {"SUV": "a practical family shape", "Wagon": "a practical family shape",
                    "People Mover": "built for families", "Van": "roomy", "Ute": "practical but less family-focused",
                    "Sedan": "fine for families", "Hatchback": "smaller for a family",
                    "Coupe": "not family-focused", "Convertible": "not family-focused"}


DEMO_SUFFIX = r"\s*[-–—]?\s*DEMO\s*[-–—]?\s*NOT\s+FOR\s+SALE\s*"


def public_label(value):
    if value is None:
        return None
    return re.sub(DEMO_SUFFIX, "", value, flags=re.IGNORECASE).strip() or value


def model_key(value):
    return re.sub(r"[\s-]", "", public_label(value)).casefold()


def same(a, b):
    return str(a).strip().casefold() == str(b).strip().casefold()


def demo_listing(car):
    text = f'{car.model} {car.variant or ""} {car.description or ""}'.upper()
    return "DEMO" in text and "NOT FOR SALE" in text


@dataclass
class Ranked:
    car: object
    score: float
    coverage: float
    reasons: list[str]
    unmet: list[str]
    unknown: list[str]
    over_budget: int
    known_fit: float
    breakdown: list[dict]


def rank(car, preferences: FinderRequest) -> Ranked:
    known_weight = total_weight = earned = 0.0
    reasons, unmet, unknown, breakdown = [], [], [], []

    def factor(name, weight, value, explanation, failure, source="listing", status=None):
        nonlocal known_weight, total_weight, earned
        weight *= preferences.criterion_importance.get(name, 2) / 2
        total_weight += weight
        criterion_labels = {
            "budget": "Budget",
            "makes": "Manufacturer",
            "models": "Model",
            "body_type": "Body type",
            "min_year": "Model year",
            "max_mileage": "Kilometres",
            "fuel_type": "Fuel type",
            "transmission": "Transmission",
            "drivetrain": "Drivetrain",
            "location": "Location",
            "min_seats": "Seating",
        }
        status = status or (
            "unknown"
            if value is None
            else "matched" if value == 1 else "unmet" if value == 0 else "partial"
        )
        detail = explanation if value is None or status == "matched" else failure
        breakdown.append(
            {
                "criterion": name,
                "label": criterion_labels.get(name, LABELS.get(name, name)),
                "weight": weight,
                "fit_percent": None if value is None else round(value * 100, 1),
                "status": status,
                "explanation": detail,
                "source": None if value is None and source == "listing" else source,
            }
        )
        if value is None:
            unknown.append(explanation)
            return
        known_weight += weight
        earned += weight * value
        (reasons if status == "matched" else unmet).append(detail)

    def categorical(field, label, wanted, actual):
        if actual:
            if field == "location":
                fit, note = float(location_matches(wanted, actual)), None
            elif same(actual, wanted):
                fit, note = 1.0, None
            else:
                fit, note = COMPATIBILITY.get((field, wanted, actual), (0.0, None))
            if fit == 1:
                text = f"Matches your {label} preference: {wanted}" + (
                    f" ({actual} listed; {note.lower()})" if note else ""
                )
            else:
                text = f"{label.capitalize()}: {actual}; you preferred {wanted}" + (
                    f". {note}" if note else ""
                )
            return factor(field, WEIGHTS[field], fit, text, text)
        possible = (
            reference_values(car, field, model_key) if field != "location" else None
        )
        name = f"{car.make} {public_label(car.model)}"
        if possible is None:
            return factor(
                field, WEIGHTS[field], None, f"{label.capitalize()} is not recorded", ""
            )
        listed = " or ".join(sorted(map(str, possible)))
        if wanted not in possible:
            text = f"{label.capitalize()} not listed by the seller; every {name} is {listed}, never {wanted} (model reference)"
            return factor(field, WEIGHTS[field], 0.0, text, text, "model_reference")
        if len(possible) == 1:
            text = f"{label.capitalize()} not listed by the seller; every {name} is {wanted} (model reference, {round(REFERENCE_CONFIDENCE * 100)}% credit until confirmed)"
            return factor(
                field, WEIGHTS[field], REFERENCE_CONFIDENCE, text, text,
                "model_reference", "matched",
            )
        return factor(
            field, WEIGHTS[field], None,
            f"{label.capitalize()} not listed by the seller; a {name} can be {listed}",
            "", "model_reference",
        )

    def listed_or_reference_seats():
        if car.seats is not None:
            return car.seats, "listing"
        possible = reference_values(car, "seats", model_key)
        if possible and len(possible) == 1:
            return next(iter(possible)), "model_reference"
        return None, "listing"

    budget = preferences.max_budget
    assert budget is not None
    excess = max(0, car.price_nzd - budget)
    factor(
        "budget",
        WEIGHTS["budget"],
        1.0 if not excess else max(0, 1 - excess / (budget * 0.1)),
        f"Within your NZ${budget:,} maximum budget",
        f"NZ${excess:,} above your maximum budget",
    )
    for field, attr, wanted in [
        ("makes", "make", preferences.makes),
        ("models", "model", preferences.models),
    ]:
        if wanted:
            match = any(
                (
                    model_key(getattr(car, attr)) == model_key(value)
                    if field == "models"
                    else make_key(getattr(car, attr)) == make_key(value)
                )
                for value in wanted
            )
            factor(
                field,
                WEIGHTS[field],
                float(match),
                f'Matches your preferred {"manufacturer" if field == "makes" else "model"}: {public_label(getattr(car,attr))}',
                f"{public_label(getattr(car,attr))} is outside your preferred {field}",
            )
    for field in ["body_type", "fuel_type", "transmission", "drivetrain", "location"]:
        wanted = getattr(preferences, field)
        if wanted is not None:
            categorical(field, field.replace("_", " "), wanted, getattr(car, field))
    if preferences.min_year is not None:
        match = car.year >= preferences.min_year
        factor(
            "min_year",
            WEIGHTS["min_year"],
            1.0 if match else max(0, 1 - (preferences.min_year - car.year) / 10),
            f"{car.year} meets your minimum year of {preferences.min_year}",
            f"{car.year} is earlier than your preferred {preferences.min_year}",
        )
    if preferences.max_mileage is not None:
        maximum = preferences.max_mileage
        match = car.mileage_km <= maximum
        factor(
            "max_mileage",
            WEIGHTS["max_mileage"],
            (
                1.0
                if match
                else max(0, 1 - (car.mileage_km - maximum) / max(maximum, 10000))
            ),
            f"{car.mileage_km:,} km meets your {maximum:,} km preference",
            f"{car.mileage_km:,} km exceeds your preferred {maximum:,} km",
        )
    seats, seat_source = listed_or_reference_seats()
    seat_credit = 1.0 if seat_source == "listing" else REFERENCE_CONFIDENCE
    seat_note = "" if seat_source == "listing" else " (model reference; not seller-listed)"
    if preferences.min_seats is not None and "family" not in preferences.priorities:
        wanted = preferences.min_seats
        factor(
            "min_seats",
            WEIGHTS["min_seats"],
            None if seats is None else (seat_credit if seats >= wanted else 0.0),
            (
                f"{seats} seats meet your minimum of {wanted}{seat_note}"
                if seats is not None
                else "Seating capacity is not recorded"
            ),
            f"{seats} seats fall below your preference for {wanted}{seat_note}",
            seat_source,
            "matched" if seats is not None and seats >= wanted else None,
        )
    for key, importance in preferences.priorities.items():
        weight = WEIGHTS["personal"] * importance
        factor_name = (
            "min_seats"
            if key == "family" and preferences.min_seats is not None
            else key
        )
        if factor_name == "min_seats":
            weight += WEIGHTS["min_seats"]
        if key == "family" and seats is not None:
            wanted = max(5, preferences.min_seats or 5)
            body = car.body_type or next(iter(reference_values(car, "body_type", model_key) or []), None)
            # Body style is a real practicality signal (boot, rear access); unknown isn't penalised much.
            shape = FAMILY_BODY.get(body, 0.85)
            value = seat_credit * shape if seats >= wanted else 0.0
            shape_note = f"; a {body.lower()} is {FAMILY_BODY_NOTE.get(body, 'a reasonable family shape')}" if body else ""
            factor(
                factor_name,
                weight,
                value,
                f"{seats} seats meet your family seating preference ({wanted}+){seat_note}{shape_note}; space and child-seat fit are not verified",
                (f"Only {seats} seats{seat_note}; your family seating preference is {wanted}+" if seats < wanted
                 else f"{seats} seats{seat_note}{shape_note}; space and child-seat fit are not verified"),
                seat_source,
                "matched" if seats >= wanted and shape >= 0.8 else None,
            )
        else:
            value, basis = estimate(key, car, model_key)
            if value is None:
                factor(
                    factor_name,
                    weight,
                    None,
                    f"{LABELS[key]} cannot be verified from the available listing specifications",
                    "",
                )
            else:
                status = "matched" if value >= 0.65 else "unmet" if value <= 0.25 else "partial"
                text = f"{LABELS[key]} (estimate): {basis}"
                factor(factor_name, weight, value, text, text, "listing_estimate", status)
    return Ranked(
        car,
        round(earned / total_weight * 100, 1) if total_weight else 0.0,
        round(known_weight / total_weight * 100, 1),
        reasons,
        unmet,
        unknown,
        excess,
        round(earned / known_weight * 100, 1) if known_weight else 0.0,
        [
            {
                **item,
                "weight_share_percent": round(item["weight"] / total_weight * 100, 1),
                "score_points": round(
                    item["weight"] / total_weight * (item["fit_percent"] or 0), 2
                ),
            }
            for item in breakdown
        ],
    )


def sorted_key(result, mode="match"):
    if mode == "price":
        return (result.car.price_nzd, *sort_key(result))
    if mode == "newest":
        return (-result.car.year, *sort_key(result))
    if mode == "mileage":
        return (result.car.mileage_km, *sort_key(result))
    return sort_key(result)


def sort_key(result):
    return (
        -result.score,
        -result.coverage,
        result.car.price_nzd,
        -result.car.year,
        result.car.mileage_km,
        result.car.id,
    )
