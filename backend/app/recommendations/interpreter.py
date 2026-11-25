"""A deliberately small, maintained phrase taxonomy, not LLM understanding."""

import os
import re
from dataclasses import dataclass, field
from typing import Protocol

MAKES = {
    "BMW": ["bmw"],
    "Mercedes-Benz": ["mercedes", "mercedes benz", "merc"],
    "Audi": ["audi"],
    "Volkswagen": ["volkswagen", "vw"],
    "Toyota": ["toyota"],
    "Tesla": ["tesla"],
    "Ford": ["ford"],
    "Mazda": ["mazda"],
    "Hyundai": ["hyundai"],
    "Kia": ["kia"],
    "Subaru": ["subaru"],
    "Nissan": ["nissan"],
    "Lexus": ["lexus"],
    "Honda": ["honda"],
    "Suzuki": ["suzuki"],
    "Volvo": ["volvo"],
    "Porsche": ["porsche"],
    "Skoda": ["skoda"],
    "Peugeot": ["peugeot"],
    "Renault": ["renault"],
    "Alfa Romeo": ["alfa romeo"],
    "Jaguar": ["jaguar"],
    "Land Rover": ["land rover"],
    "Mahindra": ["mahindra"],
    "Mitsubishi": ["mitsubishi"],
    "Holden": ["holden"],
    "Mini": ["mini cooper", "mini countryman", "mini clubman"],
    "Jeep": ["jeep"],
}
EUROPEAN = [
    "BMW",
    "Mercedes-Benz",
    "Audi",
    "Volkswagen",
    "Volvo",
    "Porsche",
    "Skoda",
    "Peugeot",
    "Renault",
    "Alfa Romeo",
    "Jaguar",
    "Land Rover",
]
MODELS = {
    "320i": "BMW",
    "218i": "BMW",
    "C200": "Mercedes-Benz",
    "A250": "Mercedes-Benz",
    "A4": "Audi",
    "Corolla": "Toyota",
    "RAV4": "Toyota",
    "Model 3": "Tesla",
    "Model3": "Tesla",
    "Ranger": "Ford",
    "CX-5": "Mazda",
    "CX5": "Mazda",
    "Tucson": "Hyundai",
    "Sportage": "Kia",
    "Golf": "Volkswagen",
    "WRX": "Subaru",
    "X-Trail": "Nissan",
    "X Trail": "Nissan",
    "520i": "BMW",
    "X5": "BMW",
    "Supra": "Toyota",
    "Prius": "Toyota",
    "Aqua": "Toyota",
    "Hilux": "Toyota",
    "Camry": "Toyota",
    "Model Y": "Tesla",
    "Leaf": "Nissan",
    "R8": "Audi",
    "911": "Porsche",
    "IS 350": "Lexus",
    "IS350": "Lexus",
    "Giulia": "Alfa Romeo",
    "XUV700": "Mahindra",
    "Outlander": "Mitsubishi",
    "Civic": "Honda",
    "Swift": "Suzuki",
    "Ioniq 5": "Hyundai",
}
# Alternative spellings collapse to one model name for review and matching.
MODEL_CANONICAL = {"Model3": "Model 3", "CX5": "CX-5", "X Trail": "X-Trail", "IS350": "IS 350"}
LOCATIONS = [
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
]


def contains(text, phrase):
    return (
        re.search(
            r"(?<!\w)" + re.escape(phrase.lower().replace("-", " ")) + r"(?!\w)", text
        )
        is not None
    )


BODY_RULES = {
    "SUV": ["suv", "4x4 wagon"],
    "Sedan": ["sedan", "saloon"],
    "Hatchback": ["hatchback", "hatch"],
    "Wagon": ["wagon", "estate", "station wagon"],
    "Ute": ["ute", "pickup", "pick up", "double cab"],
    "Coupe": ["coupe"],
    "Van": ["van"],
    "Convertible": ["convertible", "cabriolet", "roadster"],
    "People Mover": ["people mover", "mpv", "minivan"],
}
FUEL_RULES = {
    "Electric": ["electric", "ev", "bev"],
    "Hybrid": ["hybrid"],
    "Diesel": ["diesel"],
    "Petrol": ["petrol"],
    "Plug-in Hybrid": ["plug in hybrid", "phev", "plug in"],
}
RULES = {
    "body_type": BODY_RULES,
    "fuel_type": FUEL_RULES,
    "transmission": {
        "Automatic": ["automatic", "auto"],
        "Manual": ["manual", "stick shift"],
        "CVT": ["cvt"],
    },
    "drivetrain": {
        "AWD": ["awd", "all wheel drive"],
        "4WD": ["4wd", "four wheel drive", "4x4"],
        "RWD": ["rwd", "rear wheel drive"],
        "FWD": ["fwd", "front wheel drive"],
    },
}
NUMBER_WORDS = {
    "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10, "eleven": 11, "twelve": 12,
}
# Concepts buyers mention that REVV does not hold as structured listing data.
UNSUPPORTED = {
    "colour": ["red", "blue", "black", "white", "silver", "grey", "gray", "green", "colour", "color"],
    "equipment": ["sunroof", "leather", "carplay", "androidauto", "heated seats", "reversing camera",
                  "towbar", "tow bar", "cruise control", "navigation", "sat nav", "bluetooth", "parking sensors"],
    "towing capacity": ["towing", "tow"],
    "fuel consumption": ["l/100km", "l 100km", "mpg", "fuel consumption"],
    "warranty or service history": ["warranty", "service history", "service book"],
    "safety rating": ["ancap", "safety rating", "safe"],
    "boot or cargo space": ["boot space", "cargo space", "boot", "luggage"],
}
NEGATION = re.compile(
    r"\b(?:not|no|avoid|except|without|excluding|anything but|nothing|never)\b|\bdon'?t want\b|\bdo not want\b|\bnot interested in\b"
)
# Negated *bounds* are positive constraints; rewrite before negation scoping.
BOUND_REWRITES = [
    (r"\bno (?:older|earlier) than\b", "from"),
    (r"\b(?:no|not) more than\b", "under or equal"),
    (r"\bnot over\b", "under or equal"),
    (r"\bno (?:less|fewer) than\b", "at least"),
]


@dataclass
class Interpretation:
    inferred: dict = field(default_factory=dict)
    notes: list[str] = field(default_factory=list)
    # Each: {"phrase", "field", "value"} — why a preference was inferred.
    evidence: list[dict] = field(default_factory=list)
    # Proposed exclusions from negated phrases; never applied automatically.
    suggestions: dict = field(default_factory=dict)
    # {"phrase", "concept"} for recognised-but-unsupported requests.
    unsupported: list[dict] = field(default_factory=list)


class PreferenceInterpreter(Protocol):
    def interpret(self, text: str) -> Interpretation: ...


def first_alias(words, aliases):
    return next((alias for alias in aliases if contains(words, alias)), None)


def money_value(amount, suffix):
    value = float(amount.replace(",", ""))
    if suffix in {"k", "grand"}:
        value *= 1000
    elif suffix in {"m", "mil", "million"}:
        value *= 1_000_000
    return int(value)


class RuleBasedPreferenceInterpreter:
    def interpret(self, text: str) -> Interpretation:
        if not text.strip():
            return Interpretation()
        words = re.sub(r"[-—–]", " ", text.lower())
        words = re.sub(r"\s+", " ", words)
        # Multi-word feature names that contain supported vocabulary.
        words = re.sub(r"\bandroid auto\b", "androidauto", words)
        result = Interpretation(
            notes=[
                "Only supported phrases are interpreted. Review the interpreted preferences; other text may be ignored."
            ]
        )
        found = result.evidence

        def infer(key, value, phrase):
            result.inferred[key] = value
            found.append({"phrase": phrase.strip(), "field": key, "value": value})

        for pattern, replacement in BOUND_REWRITES:
            words = re.sub(pattern, replacement, words)
        words = self._scope_negations(words, result)

        amount = r"(\d[\d,]*(?:\.\d+)?)\s*(k|grand|m|mil|million)?"
        km_unit = r"\s*(?:km|kms|kilometres|kilometers|kilometre|kilometer|klicks)\b"
        mileage = re.search(
            r"\b(?:under(?: or equal)?|below|less than|max(?:imum)?|up to)\s+(\d[\d,]*)\s*(k)?" + km_unit,
            words,
        )
        budget_text = words
        if mileage:
            budget_text = words.replace(mileage.group(0), " ")
        budget_text = re.sub(r"\d[\d,]*\s*k?" + km_unit, " ", budget_text)
        budget_text = re.sub(r"\b(?:19|20)\d{2}\b(?!\s*(?:k|grand|dollars|nzd))", " ", budget_text)
        amounts = []
        for match in re.finditer(
            r"(?:\$|nzd\s*|budget(?: of| is| around| about)?\s*\$?)" + amount
            + r"|\b(\d[\d,]*(?:\.\d+)?)\s*(k|grand)\b|\b(\d[\d,]*)\s*(?:dollars|nzd)\b",
            budget_text,
        ):
            if match.group(1):
                value = money_value(match.group(1), match.group(2))
            elif match.group(3):
                value = money_value(match.group(3), match.group(4))
            else:
                value = money_value(match.group(5), None)
            if 1000 <= value <= 100_000_000:
                amounts.append((value, match.group(0)))
        budgets = list(dict.fromkeys(value for value, _ in amounts))
        if len(budgets) == 1:
            infer("max_budget", budgets[0], amounts[0][1])
            if re.search(r"\b(?:around|about|roughly|approx(?:imately)?|ish)\b", budget_text):
                result.notes.append(
                    f"An approximate budget is treated as a firm NZ${budgets[0]:,} maximum. Raise it or enable near matches if you have flexibility."
                )
        elif len(budgets) == 2 and re.search(r"\b(?:between|from)\b.+\b(?:and|to)\b", budget_text):
            low, high = sorted(budgets)
            infer("min_budget", low, amounts[0][1])
            infer("max_budget", high, amounts[1][1])
            result.notes.append(
                "The stated budget range is treated as a hard minimum and maximum; form values override it."
            )
        elif budgets:
            result.notes.append(
                "Multiple money amounts found; enter the maximum budget in the form."
            )

        makes = []
        for make, aliases in MAKES.items():
            alias = first_alias(words, aliases)
            if alias:
                makes.append(make)
                found.append({"phrase": alias, "field": "makes", "value": make})
        if not makes and contains(words, "european"):
            makes = EUROPEAN.copy()
            found.append({"phrase": "european", "field": "makes", "value": "European brand group"})
            result.notes.append(
                "European uses the maintained brand group shown below, not a complete list or a guarantee of manufacturing location."
            )
        models = []
        for model, make in MODELS.items():
            canonical = MODEL_CANONICAL.get(model, model)
            if contains(words, model) and canonical not in models:
                models.append(canonical)
                found.append({"phrase": model.lower(), "field": "models", "value": canonical})
        if models:
            model_makes = list(dict.fromkeys(MODELS[m] for m in models))
            if makes and not set(model_makes) & set(makes):
                result.notes.append(
                    "The model and manufacturer you mentioned don’t belong together in REVV’s taxonomy; check them in the filters."
                )
            if not makes:
                makes = model_makes
        if makes:
            result.inferred["makes"] = makes
        if models:
            result.inferred["models"] = models

        for field_name, options in RULES.items():
            matches = {}
            for value, aliases in options.items():
                alias = first_alias(words, aliases)
                if alias:
                    matches[value] = alias
            if field_name == "fuel_type" and "Plug-in Hybrid" in matches:
                matches.pop("Hybrid", None)
            if len(matches) == 1:
                value, alias = next(iter(matches.items()))
                infer(field_name, value, alias)
            elif len(matches) > 1:
                result.notes.append(
                    f'Multiple {field_name.replace("_", " ")} choices found ({", ".join(matches)}); choose one with the filters.'
                )

        locations = [location for location in LOCATIONS if contains(words, location)]
        if len(locations) == 1:
            infer("location", locations[0], locations[0].lower())
        elif len(locations) > 1:
            result.notes.append(
                f"Several locations were mentioned ({', '.join(locations)}); pick one in the location filter."
            )

        year = re.search(
            r"\b(?:from|after|since|newer than|minimum year|min year)\s+(19\d{2}|20\d{2})\b", words
        )
        if year:
            infer(
                "min_year",
                int(year.group(1)) + (1 if year.group(0).startswith(("after", "newer than")) else 0),
                year.group(0),
            )
        else:
            newer = re.search(r"\b(19\d{2}|20\d{2})\s*(?:or newer|or later|onwards|\+)", words)
            if newer:
                infer("min_year", int(newer.group(1)), newer.group(0))

        seat_number = r"(\d{1,2}|" + "|".join(NUMBER_WORDS) + r")"
        seats = re.search(r"\b" + seat_number + r"\s*(?:seats|seater|seat|seaters)\b", words)
        if seats:
            raw = seats.group(1)
            infer("min_seats", int(raw) if raw.isdigit() else NUMBER_WORDS[raw], seats.group(0))
            if re.search(
                r"\b(?:need|needs|require|requires|must have|must seat|at least)\s+(?:at least\s+)?"
                + seat_number + r"\s*(?:seats|seater|seat|seaters)\b",
                words,
            ):
                result.inferred["mandatory"] = ["min_seats"]
                result.notes.append(
                    "The required seating count is a hard constraint. Unrecorded seating cannot satisfy it."
                )

        if mileage:
            value = int(mileage.group(1).replace(",", "")) * (1000 if mileage.group(2) else 1)
            if mileage.group(0).startswith(("under ", "below", "less than")) and "or equal" not in mileage.group(0):
                value -= 1
            infer("max_mileage", value, mileage.group(0).replace(" or equal", ""))
        else:
            low = re.search(r"\blow (?:kms|km|kilometres|kilometers|mileage|k's)\b", words)
            if low:
                infer("max_mileage", 60000, low.group(0))
                result.notes.append(
                    "“Low kilometres” is interpreted as a soft preference for at most 60,000 km; adjust it if needed."
                )

        priorities = {}
        for key, aliases in {
            "sporty": ["sporty", "performance", "fast", "quick", "fun to drive"],
            "reliability": ["reliable", "reliability", "dependable"],
            "efficiency": ["fuel efficient", "efficiency", "economical", "good on gas", "good on fuel"],
            "family": ["family", "practical", "kids"],
            "luxury": ["luxury", "comfortable", "comfort", "premium"],
            "running_costs": ["low running costs", "cheap to run", "cheap to maintain"],
        }.items():
            alias = first_alias(words, aliases)
            if alias:
                priorities[key] = 2
                found.append({"phrase": alias, "field": "priorities", "value": key})
        if priorities:
            result.inferred["priorities"] = priorities

        for concept, aliases in UNSUPPORTED.items():
            alias = first_alias(words, aliases)
            if alias and not (concept == "towing capacity" and "towbar" in words):
                result.unsupported.append({"phrase": alias, "concept": concept})
        if result.unsupported:
            result.notes.append(
                "Not used for matching because REVV listings don’t record it as structured data: "
                + ", ".join(dict.fromkeys(item["concept"] for item in result.unsupported))
                + ". Check those details on the listing."
            )
        return result

    def _scope_negations(self, words, result):
        """Remove negated clauses from positive interpretation.

        Supported makes/fuels in a negated clause become *suggested*
        exclusions the user may apply; nothing is excluded automatically.
        """
        output = words
        flagged = []
        for match in NEGATION.finditer(words):
            clause = re.split(r"[,.;!?]|\b(?:but|and|with|in|under|around|for)\b", words[match.end():], maxsplit=1)[0]
            span = words[match.start(): match.end() + len(clause)]
            makes = [m for m, aliases in MAKES.items() if first_alias(clause, aliases)]
            makes += [MODELS[m] for m in MODELS if contains(clause, m) and MODELS[m] not in makes]
            fuels = [f for f, aliases in FUEL_RULES.items() if first_alias(clause, aliases)]
            if "Plug-in Hybrid" in fuels:
                fuels.remove("Hybrid") if "Hybrid" in fuels else None
            if makes:
                result.suggestions.setdefault("exclude_makes", [])
                result.suggestions["exclude_makes"] += [m for m in makes if m not in result.suggestions["exclude_makes"]]
            if fuels:
                result.suggestions.setdefault("exclude_fuels", [])
                result.suggestions["exclude_fuels"] += [f for f in fuels if f not in result.suggestions["exclude_fuels"]]
            if not (makes or fuels):
                flagged.append(span.strip())
            output = output.replace(span, " ", 1)
        if result.suggestions:
            parts = []
            if result.suggestions.get("exclude_makes"):
                parts.append("manufacturers " + ", ".join(result.suggestions["exclude_makes"]))
            if result.suggestions.get("exclude_fuels"):
                parts.append("fuel types " + ", ".join(result.suggestions["exclude_fuels"]))
            result.notes.append(
                "You mentioned not wanting " + " and ".join(parts)
                + ". These are offered as exclusions to review and apply; they are not applied automatically."
            )
        if flagged:
            result.notes.append(
                "These negated phrases were not interpreted: "
                + "; ".join(f"“{item}”" for item in dict.fromkeys(flagged) if item)
                + ". Use the filters to express exclusions or requirements."
            )
        return output


def get_interpreter() -> PreferenceInterpreter:
    provider = os.getenv("REVV_AI_PROVIDER", "rules").strip().lower()
    if provider != "rules":
        raise ValueError(
            "Only the free rules provider is available. No external AI service was called."
        )
    return RuleBasedPreferenceInterpreter()
