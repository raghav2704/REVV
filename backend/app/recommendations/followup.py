"""Conversational follow-ups on an existing finder search.

After seeing results a buyer types what to change ("cheaper", "newer, no BMW",
"only SUVs in Auckland", "any make"). This module turns that into concrete edits
to the *current* preferences and reports each edit in plain language, so the
change is visible and can be undone. Nothing here touches the database.

Relative requests (cheaper, newer, lower km, sportier ...) are resolved against
the current search, or against the cars currently shown when the search has no
value for that field. Absolute requests ("under $30k", "SUV", "Toyota") come from
the same rule-based interpreter as the main description. In a follow-up, a
negated make or fuel ("no diesel") is a direct instruction, so it is applied as
an exclusion (and listed as a change) rather than only suggested.
"""

import re
from dataclasses import dataclass, field
from datetime import date
from statistics import median

from app.recommendations.interpreter import RuleBasedPreferenceInterpreter
from app.recommendations.schemas import FinderRequest

CURRENT_YEAR = date.today().year
PRIORITY_LABELS = {
    "sporty": "sporty / performance",
    "reliability": "reliability",
    "efficiency": "fuel efficiency",
    "family": "family practicality",
    "luxury": "luxury",
    "running_costs": "low running costs",
}
FIELD_LABELS = {
    "body_type": "Body type",
    "fuel_type": "Fuel",
    "transmission": "Transmission",
    "drivetrain": "Drivetrain",
    "location": "Location",
    "min_year": "Year",
    "max_mileage": "Kilometres",
    "min_seats": "Seats",
}

# Relative intents: (pattern, intent). Checked on normalised lower-case text.
RELATIVE = [
    (r"\b(cheaper|less expensive|lower (?:the |my )?budget|spend less|more affordable|bring (?:the )?price down|too expensive|too pricey)\b", "cheaper"),
    (r"\b(higher (?:the |my )?budget|raise (?:the |my )?budget|increase (?:the |my )?budget|spend more|stretch (?:the |my )?budget|more money|can spend more)\b", "dearer"),
    (r"\b(newer|more recent|later model|less old)\b", "newer"),
    (r"\b(any year|older is fine|older is ok|year doesn'?t matter|don'?t care about (?:the )?year)\b", "any_year"),
    (r"\b(lower|less|fewer|lower the) (?:km|kms|kilometres|kilometers|mileage|miles)\b|\blow(?:er)? (?:km|kms|mileage|kilometres|kilometers)\b", "lower_km"),
    (r"\b(any (?:km|kms|mileage|kilometres)|mileage doesn'?t matter|km doesn'?t matter)\b", "any_km"),
    (r"\b(any (?:make|brand|manufacturer)s?|other (?:makes|brands)|all (?:makes|brands)|don'?t care about (?:the )?(?:make|brand))\b", "any_make"),
    (r"\b(anywhere|any (?:location|city|region|where)|all of nz|nationwide|whole country)\b", "any_location"),
    (r"\b(any (?:body|type|shape|style)|any body type)\b", "any_body"),
    (r"\b(any fuel|fuel doesn'?t matter)\b", "any_fuel"),
    (r"\b(any (?:gearbox|transmission))\b", "any_transmission"),
    (r"\b(a (?:bit|little) over(?: budget)?|over budget is (?:ok|fine)|slightly over|near matches)\b", "near"),
    (r"\b(start (?:again|over)|reset|clear (?:everything|all|the filters))\b", "reset"),
    (r"\b(sportier|faster|quicker|more (?:sporty|fun|power|powerful|performance))\b", "p:sporty"),
    (r"\b(more reliable|reliable)\b", "p:reliability"),
    (r"\b(more (?:economical|efficient)|better (?:economy|on fuel)|cheaper to run|lower running costs?|save (?:on )?fuel)\b", "p:efficiency"),
    (r"\b(more (?:luxurious|premium|upmarket)|fancier|nicer interior)\b", "p:luxury"),
    (r"\b(more (?:room|space|practical)|bigger|roomier|for (?:the )?family|family car)\b", "p:family"),
]
ADDITIVE = re.compile(r"\b(also|too|as well|or|plus|add)\b")
EXAMPLES = "“cheaper”, “newer”, “lower km”, “SUV only”, “no diesel”, “any make” or “under $30k”"


def money(value: int) -> str:
    return f"${value:,.0f}"


def round_to(value: float, step: int) -> int:
    return int(round(value / step) * step)


@dataclass
class FollowUp:
    preferences: dict
    changes: list[dict] = field(default_factory=list)
    unsupported: list[dict] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    def change(self, field_name: str, label: str):
        self.changes.append({"field": field_name, "label": label})


def _text(value):
    return re.sub(r"\s+", " ", re.sub(r"[-—–]", " ", value.lower())).strip()


def apply_follow_up(current: FinderRequest, text: str, shown_years=(), shown_mileages=()) -> FollowUp:
    prefs = current.model_dump(exclude={"text", "limit"})
    result = FollowUp(preferences=prefs)
    words = _text(text)
    if not words:
        return result
    intents = [intent for pattern, intent in RELATIVE if re.search(pattern, words)]
    # "cheaper to run" is about running costs, not the asking price.
    if "p:efficiency" in intents and re.search(r"cheaper to run", words):
        intents = [i for i in intents if i != "cheaper"]
    if "reset" in intents:
        _reset(result)

    interpretation = RuleBasedPreferenceInterpreter().interpret(text)
    found = interpretation.inferred
    result.unsupported = interpretation.unsupported
    _apply_budget(result, found, intents)
    _apply_year(result, found, intents, shown_years)
    _apply_mileage(result, found, intents, shown_mileages)
    _apply_choices(result, found, intents)
    _apply_makes(result, found, intents, words)
    _apply_exclusions(result, interpretation.suggestions)
    _apply_priorities(result, found, intents)
    if "near" in intents and not prefs.get("include_near_matches"):
        prefs["include_near_matches"] = True
        result.change("include_near_matches", "Also showing cars up to 10% over budget")

    # Drop mandatory flags for anything that no longer has a value.
    prefs["mandatory"] = [key for key in prefs.get("mandatory", []) if prefs.get(key) not in (None, [], "")]
    if found.get("mandatory"):
        prefs["mandatory"] = list(dict.fromkeys(prefs["mandatory"] + found["mandatory"]))
    if result.unsupported:
        result.notes.append(
            "Not applied because REVV listings don’t record it as structured data: "
            + ", ".join(dict.fromkeys(item["concept"] for item in result.unsupported))
            + "."
        )
    if not result.changes:
        result.notes.append(f"Nothing to change was recognised. Try {EXAMPLES}.")
    # Validate the final state with the same rules as a search.
    FinderRequest.model_validate({**prefs, "text": ""})
    return result


def _reset(result):
    prefs = result.preferences
    for key in ("makes", "models", "exclude_makes", "exclude_fuels"):
        prefs[key] = []
    for key in ("body_type", "min_year", "max_mileage", "fuel_type", "transmission", "drivetrain", "location", "min_seats", "min_budget"):
        prefs[key] = None
    prefs["priorities"], prefs["mandatory"], prefs["include_near_matches"] = {}, [], False
    result.change("reset", "Cleared all filters and preferences (budget kept)")


def _apply_budget(result, found, intents):
    prefs = result.preferences
    old = prefs.get("max_budget")
    new = found.get("max_budget")
    if new is None and old and "cheaper" in intents:
        new = max(1000, round_to(old * 0.85, 500))
    elif new is None and old and "dearer" in intents:
        new = round_to(old * 1.2, 500)
    if new and new != old:
        prefs["max_budget"] = new
        verb = "lowered" if old and new < old else "raised" if old else "set"
        result.change("max_budget", f"Maximum budget {verb} to {money(new)}" + (f" (was {money(old)})" if old else ""))
        if prefs.get("min_budget") and prefs["min_budget"] > new:
            prefs["min_budget"] = None
            result.change("min_budget", "Minimum budget removed (it was above the new maximum)")
    if found.get("min_budget") and found["min_budget"] != prefs.get("min_budget"):
        prefs["min_budget"] = found["min_budget"]
        result.change("min_budget", f"Minimum budget set to {money(found['min_budget'])}")


def _apply_year(result, found, intents, shown_years):
    prefs = result.preferences
    old = prefs.get("min_year")
    new = found.get("min_year")
    if new is None and "newer" in intents:
        base = old or (int(median(shown_years)) if shown_years else CURRENT_YEAR - 6)
        new = min(CURRENT_YEAR, base + 1)
    explicit = found.get("min_year") is not None
    mandatory = prefs.get("mandatory") or []
    if new and (new != old or (explicit and "min_year" not in mandatory)):
        prefs["min_year"] = new
        if explicit:
            # A stated year ("2024 or newer", "made in the last 2 years") is an instruction:
            # only show cars from that year on, like an exclusion.
            prefs["mandatory"] = list(dict.fromkeys(mandatory + ["min_year"]))
            result.change("min_year", f"Only {new} or newer" + (f" (was {old})" if old and old != new else ""))
        else:
            verb = "Only" if "min_year" in mandatory else "Preferring"
            result.change("min_year", f"{verb} {new} or newer" + (f" (was {old})" if old else ""))
    elif "any_year" in intents and old:
        prefs["min_year"] = None
        result.change("min_year", "Any year")


def _apply_mileage(result, found, intents, shown_mileages):
    prefs = result.preferences
    old = prefs.get("max_mileage")
    new = found.get("max_mileage")
    if new is None and "lower_km" in intents:
        base = old or (int(median(shown_mileages)) if shown_mileages else 100_000)
        new = max(5000, round_to(base * 0.75, 1000))
    if new is not None and new != old:
        prefs["max_mileage"] = new
        result.change("max_mileage", f"Preferring under {new:,} km" + (f" (was {old:,} km)" if old else ""))
    elif "any_km" in intents and old:
        prefs["max_mileage"] = None
        result.change("max_mileage", "Any kilometres")


def _apply_choices(result, found, intents):
    prefs = result.preferences
    clears = {"any_location": "location", "any_body": "body_type", "any_fuel": "fuel_type", "any_transmission": "transmission"}
    for intent, key in clears.items():
        if intent in intents and prefs.get(key) and key not in found:
            prefs[key] = None
            result.change(key, f"{FIELD_LABELS[key]}: any")
    for key in ("body_type", "fuel_type", "transmission", "drivetrain", "location", "min_seats"):
        value = found.get(key)
        if value is None or value == prefs.get(key):
            continue
        if key == "fuel_type" and value in prefs.get("exclude_fuels", []):
            prefs["exclude_fuels"] = [f for f in prefs["exclude_fuels"] if f != value]
            result.change("exclude_fuels", f"No longer excluding {value}")
        old = prefs.get(key)
        prefs[key] = value
        shown = f"{value}+" if key == "min_seats" else value
        result.change(key, f"{FIELD_LABELS[key]}: {shown}" + (f" (was {old})" if old else ""))


def _apply_makes(result, found, intents, words):
    prefs = result.preferences
    makes, models = found.get("makes", []), found.get("models", [])
    if "any_make" in intents and not (makes or models) and (prefs.get("makes") or prefs.get("models")):
        prefs["makes"], prefs["models"] = [], []
        result.change("makes", "Any make or model")
        return
    if not (makes or models):
        return
    additive = bool(ADDITIVE.search(words))
    for key, values in (("makes", makes), ("models", models)):
        if not values:
            continue
        existing = prefs.get(key, [])
        merged = list(dict.fromkeys(existing + values)) if additive else list(values)
        if merged == existing:
            continue
        prefs[key] = merged[:12]
        noun = "Makes" if key == "makes" else "Models"
        result.change(key, f"{noun}: {', '.join(prefs[key])}" + (" (added)" if additive and existing else ""))
        # Choosing a make you had excluded un-excludes it.
        if key == "makes":
            excluded = [m for m in prefs.get("exclude_makes", []) if m.casefold() not in {v.casefold() for v in values}]
            if excluded != prefs.get("exclude_makes", []):
                prefs["exclude_makes"] = excluded
                result.change("exclude_makes", "Removed a conflicting make exclusion")
    if makes and not models and prefs.get("models") and not additive:
        prefs["models"] = []
        result.change("models", "Model filter cleared for the new make")


def _apply_exclusions(result, suggestions):
    prefs = result.preferences
    for make in suggestions.get("exclude_makes", []):
        if make in prefs.get("exclude_makes", []):
            continue
        prefs["exclude_makes"] = prefs.get("exclude_makes", []) + [make]
        prefs["makes"] = [m for m in prefs.get("makes", []) if m.casefold() != make.casefold()]
        result.change("exclude_makes", f"Excluding {make}")
    for fuel in suggestions.get("exclude_fuels", []):
        if fuel in prefs.get("exclude_fuels", []):
            continue
        prefs["exclude_fuels"] = prefs.get("exclude_fuels", []) + [fuel]
        if prefs.get("fuel_type") == fuel:
            prefs["fuel_type"] = None
        result.change("exclude_fuels", f"Excluding {fuel}")


def _apply_priorities(result, found, intents):
    prefs = result.preferences
    wanted = {intent[2:] for intent in intents if intent.startswith("p:")}
    wanted |= set(found.get("priorities", {}))
    for key in sorted(wanted):
        if prefs.get("priorities", {}).get(key) == 3:
            continue
        prefs["priorities"] = {**prefs.get("priorities", {}), key: 3}
        result.change("priorities", f"Prioritising {PRIORITY_LABELS[key]}")
