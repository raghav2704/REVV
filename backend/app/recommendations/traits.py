"""Transparent estimates for buyer priorities, from facts the listing actually holds.

"Cheap to run", "sporty", "luxurious" and "economical" used to be scored as
unknown on every car, so a buyer who said "cheap to run" saw every listing at
the same low fit. These estimates use only objective listing facts (fuel type,
engine size, body style, drivetrain, trim badges, brand positioning) and always
say what they're based on. They are estimates, so they never earn full
confidence, and they never claim anything about condition or reliability,
which listings can't show and which stays unknown.
"""

import re

from app.recommendations.reference import reference_values

ESTIMATE_CONFIDENCE = 0.85  # estimates never count as fully as seller-listed facts
PREMIUM_MAKES = {
    "bmw", "mercedes-benz", "audi", "lexus", "porsche", "volvo", "land rover", "jaguar", "genesis",
    "tesla", "maserati", "bentley", "rolls-royce", "aston martin", "alfa romeo", "polestar", "mercedes-amg",
}
# Genuine performance models and trims.
PERFORMANCE_BADGES = re.compile(
    r"\b(gti|type r|sti|wrx|amg|m\d{1,3}i?|gr|supra|911|r8|mx-5|86|brz|golf r|rs\d|n\b)",
    re.I,
)
# Sporty-looking trims on everyday cars: some credit, not much.
MILD_SPORT_BADGES = re.compile(r"\b(rs|sport|m sport|gt|n line|ss|turbo)\b", re.I)
LUXURY_TRIMS = re.compile(r"\b(limited|ltd|premium|platinum|prestige|luxury|vrx|takami|titanium|exclusive|signature)\b", re.I)
SPORTY_BODIES = {"Coupe", "Convertible"}


def listed(car, field, model_key):
    """The seller's value, or the single value REVV's model reference allows."""
    value = getattr(car, field, None)
    if value:
        return value
    possible = reference_values(car, field, model_key)
    if possible and len(possible) == 1:
        return next(iter(possible))
    return None


def _engine_band(cc):
    if cc <= 1300:
        return 0.8, "small"
    if cc <= 1600:
        return 0.65, "modest"
    if cc <= 2000:
        return 0.5, "mid-size"
    if cc <= 2500:
        return 0.35, "larger"
    return 0.2, "large"


def efficiency(car, model_key):
    fuel = listed(car, "fuel_type", model_key)
    cc = getattr(car, "engine_cc", None)
    if fuel == "Electric":
        return 1.0, "Electric: uses no fuel"
    if fuel == "Plug-in Hybrid":
        return 0.9, "Plug-in hybrid: can do short trips on electricity"
    if fuel == "Hybrid":
        return 0.85, "Hybrid: typically uses less fuel, especially in town"
    if fuel in {"Petrol", "Diesel"} and cc:
        value, size = _engine_band(cc)
        if fuel == "Diesel":
            value = min(0.8, value + 0.1)
        return value, f"{cc / 1000:.1f}-litre {fuel.lower()} engine ({size} for its type)"
    return None, None


def running_costs(car, model_key):
    value, basis = efficiency(car, model_key)
    if value is None:
        return None, None
    fuel = listed(car, "fuel_type", model_key)
    if fuel in {"Electric", "Diesel", "Plug-in Hybrid"}:
        value -= 0.1
        basis += "; pays road user charges in NZ"
    if getattr(car, "make", "").lower() in PREMIUM_MAKES:
        value -= 0.15
        basis += "; premium brands usually cost more to service and insure"
    return max(0.05, value), basis


def sporty(car, model_key):
    body = listed(car, "body_type", model_key)
    drive = listed(car, "drivetrain", model_key)
    cc = getattr(car, "engine_cc", None)
    badge_text = f"{car.model} {getattr(car, 'variant', '') or ''}"
    badge = PERFORMANCE_BADGES.search(badge_text)
    if badge:
        return 0.95, f"Performance model or trim ({badge.group(0).strip()})"
    if body in SPORTY_BODIES:
        return 0.85, f"{body} body style"
    if cc and cc >= 3000:
        return 0.75, f"{cc / 1000:.1f}-litre engine"
    if cc and cc >= 2000 and drive in {"RWD", "AWD"}:
        return 0.55, f"{cc / 1000:.1f}-litre engine with {drive}"
    mild = MILD_SPORT_BADGES.search(badge_text)
    if mild:
        return 0.45, f"Sporty-styled trim ({mild.group(0)}) on an everyday car"
    if cc or body:
        return 0.2, "Everyday rather than performance-focused specification"
    return None, None


def luxury(car, model_key):
    trim = LUXURY_TRIMS.search(f"{car.model} {getattr(car, 'variant', '') or ''}")
    if (getattr(car, "make", "") or "").lower() in PREMIUM_MAKES:
        return 0.85, f"{car.make} is a premium brand (positioning, not condition)"
    if trim:
        return 0.6, f"Higher trim level ({trim.group(0)})"
    return 0.25, "Mainstream brand and trim"


ESTIMATORS = {
    "efficiency": efficiency,
    "running_costs": running_costs,
    "sporty": sporty,
    "luxury": luxury,
}


def estimate(key, car, model_key):
    """(fit 0..1 or None, basis text). None means no listing evidence: stays unknown."""
    estimator = ESTIMATORS.get(key)
    if estimator is None:
        return None, None
    value, basis = estimator(car, model_key)
    if value is None:
        return None, None
    return round(value * ESTIMATE_CONFIDENCE, 3), basis
