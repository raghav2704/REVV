"""Curated model-line reference facts and value normalization.

Each entry lists the *complete set of values* a model line can have for an
attribute. Only attributes that are invariant (or bounded) across the whole
line are recorded. Unrecorded attributes stay unknown. These are factual
model-line properties, not quality judgements, and are never used for hard
("Must have") filters, which rely on seller-listed data only.

The engine uses a reference set only when the seller left the field blank:
- wanted value not in the set   -> confidently unmet
- set is exactly {wanted}       -> matched, at REFERENCE_CONFIDENCE credit
- wanted value is one of several -> stays unknown, with the possibilities shown
"""

import re
import unicodedata

REFERENCE_CONFIDENCE = 0.8
REFERENCE_VERSION = "2026-11-25"

# (make, model key, year_from, year_to, facts). Model keys use engine.model_key.
MODEL_REFERENCE = [
    ("Tesla", "model3", 2017, None, {"fuel_type": {"Electric"}, "body_type": {"Sedan"}, "seats": {5}}),
    ("Tesla", "modely", 2020, None, {"fuel_type": {"Electric"}, "body_type": {"SUV"}}),
    ("Nissan", "leaf", 2010, None, {"fuel_type": {"Electric"}, "body_type": {"Hatchback"}, "seats": {5}}),
    ("Hyundai", "ioniq5", 2021, None, {"fuel_type": {"Electric"}, "body_type": {"SUV"}, "seats": {5}}),
    ("Toyota", "supra", 2019, None, {"body_type": {"Coupe"}, "fuel_type": {"Petrol"}, "drivetrain": {"RWD"}, "seats": {2}}),
    ("Toyota", "prius", None, None, {"fuel_type": {"Hybrid", "Plug-in Hybrid"}, "body_type": {"Hatchback", "Wagon"}}),
    ("Toyota", "aqua", None, None, {"fuel_type": {"Hybrid"}, "body_type": {"Hatchback"}, "seats": {5}}),
    ("Toyota", "corolla", 2000, None, {"body_type": {"Hatchback", "Sedan", "Wagon"}, "fuel_type": {"Petrol", "Hybrid"}}),
    ("Toyota", "rav4", None, None, {"body_type": {"SUV"}}),
    ("Toyota", "hilux", None, None, {"body_type": {"Ute"}}),
    ("Ford", "ranger", None, None, {"body_type": {"Ute"}}),
    ("Mazda", "cx5", 2012, None, {"body_type": {"SUV"}, "seats": {5}}),
    ("BMW", "x5", None, None, {"body_type": {"SUV"}}),
    ("BMW", "320i", None, None, {"fuel_type": {"Petrol"}, "body_type": {"Sedan", "Wagon", "Hatchback"}}),
    ("BMW", "520i", None, None, {"fuel_type": {"Petrol"}, "body_type": {"Sedan", "Wagon"}}),
    ("Mercedes-Benz", "c200", None, None, {"fuel_type": {"Petrol"}, "body_type": {"Sedan", "Wagon", "Coupe", "Convertible"}}),
    ("Audi", "a4", None, None, {"body_type": {"Sedan", "Wagon", "Convertible"}}),
    ("Audi", "r8", None, None, {"body_type": {"Coupe", "Convertible"}, "fuel_type": {"Petrol"}, "seats": {2}}),
    ("Porsche", "911", None, None, {"body_type": {"Coupe", "Convertible"}, "fuel_type": {"Petrol"}}),
    ("Lexus", "is350", None, None, {"body_type": {"Sedan", "Convertible"}, "fuel_type": {"Petrol"}}),
    ("Alfa Romeo", "giulia", 2016, None, {"body_type": {"Sedan"}}),
    ("Mahindra", "xuv700", None, None, {"body_type": {"SUV"}}),
]

MAKE_ALIASES = {
    "mercedes": "Mercedes-Benz",
    "mercedesbenz": "Mercedes-Benz",
    "merc": "Mercedes-Benz",
    "vw": "Volkswagen",
    "landrover": "Land Rover",
    "alfaromeo": "Alfa Romeo",
    "alfa": "Alfa Romeo",
}

# Listing suburb/town -> the city or region a buyer is likely to search for.
REGION_OF = {
    "north shore": "Auckland", "takapuna": "Auckland", "albany": "Auckland",
    "manukau": "Auckland", "papakura": "Auckland", "henderson": "Auckland",
    "east tamaki": "Auckland", "penrose": "Auckland", "mt wellington": "Auckland",
    "mount wellington": "Auckland", "botany": "Auckland", "pukekohe": "Auckland",
    "lower hutt": "Wellington", "upper hutt": "Wellington", "porirua": "Wellington",
    "petone": "Wellington", "rolleston": "Christchurch", "riccarton": "Christchurch",
    "hornby": "Christchurch", "mount maunganui": "Tauranga", "papamoa": "Tauranga",
    "frankton": "Queenstown", "hastings": "Napier", "richmond": "Nelson",
}


def fold(value):
    """Casefold and strip diacritics (Whangārei == Whangarei)."""
    text = unicodedata.normalize("NFKD", str(value))
    return "".join(c for c in text if not unicodedata.combining(c)).strip().casefold()


def make_key(value):
    key = re.sub(r"[^0-9a-z]", "", fold(value))
    canonical = MAKE_ALIASES.get(key)
    return re.sub(r"[^0-9a-z]", "", fold(canonical)) if canonical else key


def location_matches(wanted, actual):
    wanted_key, actual_key = fold(wanted), fold(actual)
    if not wanted_key or not actual_key:
        return False
    if wanted_key in actual_key:
        return True
    region = next(
        (city for place, city in REGION_OF.items() if place in actual_key), None
    )
    return region is not None and fold(region) == wanted_key


def reference_values(car, field, model_key):
    year = getattr(car, "year", None)
    for make, key, year_from, year_to, facts in MODEL_REFERENCE:
        if make_key(car.make) != make_key(make) or model_key(car.model) != key:
            continue
        if year is not None and (
            (year_from is not None and year < year_from)
            or (year_to is not None and year > year_to)
        ):
            continue
        if field in facts:
            return facts[field]
    return None


# Seller-listed value compatibility: (wanted, actual) -> (fit, explanation).
# CVT is a kind of automatic; the reverse is uncertain. Mandatory filters use
# COMPATIBLE_FOR_MANDATORY only for the full-credit case.
COMPATIBILITY = {
    ("transmission", "Automatic", "CVT"): (1.0, "CVT is a type of automatic transmission"),
    ("transmission", "CVT", "Automatic"): (0.5, "Listed as Automatic; it may or may not be a CVT"),
    ("fuel_type", "Hybrid", "Plug-in Hybrid"): (0.5, "A plug-in hybrid is related to, but not the same as, a self-charging hybrid"),
    ("fuel_type", "Plug-in Hybrid", "Hybrid"): (0.25, "A self-charging hybrid cannot be plugged in"),
    ("drivetrain", "AWD", "4WD"): (0.5, "4WD also drives all wheels, but usually works differently from AWD"),
    ("drivetrain", "4WD", "AWD"): (0.5, "AWD drives all wheels but usually lacks 4WD low-range gearing"),
}
COMPATIBLE_FOR_MANDATORY = {"transmission": {"Automatic": ["Automatic", "CVT"]}}
