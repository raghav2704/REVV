"""Public, bounded, rules-only recommendations; no buyer profile is stored."""

import re
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import case, func, select, text, and_, not_, or_
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from app.database import SessionLocal
from app.models import Vehicle, VehicleImage
from app.security import auth_rate_limit
from app.recommendations.schemas import FinderRequest
from app.ai.config import settings as ai_settings
from app.ai.metered import metered_interpreter
from app.recommendations.interpreter import RuleBasedPreferenceInterpreter, get_interpreter
from app.recommendations.followup import apply_follow_up
from app.recommendations.insights import summarise
from app.recommendations.reference import (
    COMPATIBLE_FOR_MANDATORY,
    REGION_OF,
    fold,
    REFERENCE_VERSION,
    make_key,
    reference_values,
)
from app.recommendations.engine import (
    demo_listing,
    rank,
    sort_key,
    sorted_key,
    public_label,
    model_key,
    DEMO_SUFFIX,
)

router = APIRouter(prefix="/api/v1/recommendations", tags=["Smart Car Finder"])
CANDIDATE_LIMIT = 2000
SCORING_VERSION = "2.1"


def make_column():
    """SQL equivalent of reference.make_key for seller-entered makes."""
    column = func.regexp_replace(func.lower(Vehicle.make), "[^0-9a-z]", "", "g")
    return case(
        (column.in_(["mercedes", "merc"]), "mercedesbenz"),
        (column == "vw", "volkswagen"),
        (column == "alfa", "alfaromeo"),
        else_=column,
    )


def get_db():
    with SessionLocal() as db:
        yield db


def bounded_rows(db, query):
    try:
        return db.scalars(query).all()
    except OperationalError:
        db.rollback()
        raise HTTPException(
            503,
            "The search could not finish. Narrow your filters or try again shortly.",
        ) from None


# Claude readings per visitor address per day. Above this the free rules reader is
# used (with a note), so one visitor cannot drain the shared daily AI budget.
AI_READS_PER_IP_PER_DAY = 150
AI_LIMIT_NOTE = "You've used a lot of AI searches today, so the free rule-based reader was used."


def _interpreter(db, request=None):
    """Spend-capped and usage-recorded when a database session is available."""
    if db is None or not ai_settings().claude_enabled:
        return get_interpreter(), None
    if request is not None:
        try:
            auth_rate_limit(request, "finder_ai_ip_day", AI_READS_PER_IP_PER_DAY, 86400)
        except HTTPException:
            return RuleBasedPreferenceInterpreter(), AI_LIMIT_NOTE
    return metered_interpreter(db)


def interpret_request(payload, db=None, request=None):
    interpreter, cap_note = _interpreter(db, request) if payload.text.strip() else (get_interpreter(), None)
    interpretation = interpreter.interpret(payload.text)
    if cap_note:
        interpretation.notes.insert(0, cap_note)
    explicit = {
        key: value
        for key, value in payload.model_dump().items()
        if value is not None and value != [] and value != {} and value != ""
    }
    inferred = dict(interpretation.inferred)
    if payload.exclude_makes and "makes" in inferred:
        inferred["makes"] = [
            make
            for make in inferred["makes"]
            if make.casefold()
            not in {value.casefold() for value in payload.exclude_makes}
        ]
        interpretation.notes.append(
            "Explicit manufacturer exclusions override text-derived manufacturer preferences."
        )
    if inferred.get("fuel_type") in payload.exclude_fuels:
        inferred.pop("fuel_type")
        interpretation.notes.append(
            "Explicit fuel exclusions override the text-derived fuel preference."
        )
    merged = {**inferred, **explicit}
    merged["mandatory"] = list(
        dict.fromkeys(interpretation.inferred.get("mandatory", []) + payload.mandatory)
    )
    merged["priorities"] = {
        **interpretation.inferred.get("priorities", {}),
        **payload.priorities,
    }
    preferences = FinderRequest.model_validate(merged)
    if preferences.max_budget is None:
        raise HTTPException(
            422,
            "Enter a maximum budget, or use a supported amount such as $35,000 in your description.",
        )
    for field in preferences.mandatory:
        if getattr(preferences, field) in (None, [], ""):
            raise HTTPException(422, f"Choose a value for mandatory filter: {field}")
    notes = interpretation.notes.copy()
    if interpretation.inferred:
        notes.append(
            "Filled-in form selections override interpreted text. Clear the description to remove text-derived preferences. Text-derived filters are soft unless a supported seating requirement is explicitly mandatory. Budget is always a hard limit for best matches."
        )
    return preferences, interpretation, notes


def interpretation_payload(interpretation):
    return {
        "interpreted": interpretation.inferred,
        "evidence": interpretation.evidence,
        "suggestions": interpretation.suggestions,
        "unsupported": interpretation.unsupported,
    }


class InterpretRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(max_length=1000)

    @field_validator("text")
    @classmethod
    def safe_text(cls, value):
        if any(ord(char) < 32 and char not in "\n\r\t" for char in value):
            raise ValueError("Unsupported control character")
        return value.strip()


@router.post("/interpret")
def interpret_text(payload: InterpretRequest, request: Request, db: Session = Depends(get_db)):
    """Preview what the rules understood. Nothing stored (the database is only
    used for the shared AI spend cap when Claude is enabled)."""
    auth_rate_limit(request, "car_finder_interpret_ip", 60, 60)
    try:
        interpreter, cap_note = _interpreter(db, request) if payload.text.strip() else (get_interpreter(), None)
        interpretation = interpreter.interpret(payload.text)
        if cap_note:
            interpretation.notes.insert(0, cap_note)
    except ValueError:
        raise HTTPException(
            503,
            "Only the free rules provider is available. No external AI service was called.",
        ) from None
    return {"provider": interpretation.provider, "notes": interpretation.notes, **interpretation_payload(interpretation)}


class FollowUpRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=300)
    current: FinderRequest
    shown_years: list[int] = Field(default_factory=list, max_length=40)
    shown_mileages: list[int] = Field(default_factory=list, max_length=40)

    @field_validator("text")
    @classmethod
    def safe_text(cls, value):
        if any(ord(char) < 32 and char not in "\n\r\t" for char in value):
            raise ValueError("Unsupported control character")
        return value.strip()

    @field_validator("shown_years", "shown_mileages")
    @classmethod
    def plausible(cls, values):
        if any(value < 0 or value > 2_000_000 for value in values):
            raise ValueError("Out of range")
        return values


@router.post("/follow-up")
def follow_up(payload: FollowUpRequest, request: Request, db: Session = Depends(get_db)):
    """Apply a conversational change ("cheaper, no diesel") to the current search.

    Returns the updated preferences and a plain-language list of every change, so
    the client can show and undo them. Rule-based, no database access, nothing stored.
    """
    auth_rate_limit(request, "car_finder_followup_ip", 60, 60)
    try:
        # Fold the original description into the filters first, so the follow-up
        # is applied to what the search actually used ("anywhere" then wins over
        # an "in Auckland" in the description). The client clears the description.
        current = payload.current
        if current.text:
            current, _, _ = interpret_request(current, db, request)
        outcome = apply_follow_up(
            current, payload.text, payload.shown_years, payload.shown_mileages
        )
    except ValidationError:
        raise HTTPException(
            422,
            "That change would make the search invalid (for example a minimum above the maximum). Try wording it differently or use the filters.",
        ) from None
    except ValueError:
        raise HTTPException(
            503,
            "Only the free rules provider is available. No external AI service was called.",
        ) from None
    return {
        "provider": "rules",
        "understood": bool(outcome.changes),
        "changes": outcome.changes,
        "preferences": outcome.preferences,
        "unsupported": outcome.unsupported,
        "notes": outcome.notes,
    }


def eligible_query(preferences: FinderRequest):
    """Hard eligibility shared by the finder and saved searches (no scoring)."""
    ceiling = (
        preferences.max_budget
        * (110 if preferences.include_near_matches else 100)
        // 100
    )
    query = select(Vehicle).where(
        Vehicle.listing_status == "active", Vehicle.price_nzd <= ceiling
    )
    if preferences.exclude_demo:
        demo_text = func.upper(
            func.concat_ws(" ", Vehicle.model, Vehicle.variant, Vehicle.description)
        )
        query = query.where(
            not_(and_(demo_text.contains("DEMO"), demo_text.contains("NOT FOR SALE")))
        )
    if preferences.exclude_makes:
        query = query.where(
            make_column().not_in([make_key(item) for item in preferences.exclude_makes])
        )
    if preferences.exclude_fuels:
        # Unknown fuel must not silently pass a hard exclusion. Unlisted fuel
        # passes only when the model reference rules out every excluded fuel.
        query = query.where(
            or_(
                Vehicle.fuel_type.is_(None),
                func.lower(Vehicle.fuel_type).not_in(
                    [item.casefold() for item in preferences.exclude_fuels]
                ),
            )
        )
    if preferences.min_budget is not None:
        query = query.where(Vehicle.price_nzd >= preferences.min_budget)
    for field in preferences.mandatory:
        value = getattr(preferences, field)
        if field in {"makes", "models"}:
            if field == "models":
                column = func.regexp_replace(
                    func.regexp_replace(Vehicle.model, DEMO_SUFFIX, "", "i"),
                    r"[\s-]",
                    "",
                    "g",
                )
                values = [model_key(item) for item in value]
                query = query.where(func.lower(column).in_(values))
            else:
                query = query.where(make_column().in_([make_key(i) for i in value]))
        elif field == "min_seats":
            query = query.where(Vehicle.seats >= value)
        elif field == "min_year":
            query = query.where(Vehicle.year >= value)
        elif field == "max_mileage":
            query = query.where(Vehicle.mileage_km <= value)
        elif field == "location":
            places = [value.casefold()] + [
                place for place, city in REGION_OF.items() if fold(city) == fold(value)
            ]
            query = query.where(
                or_(
                    *(
                        func.lower(Vehicle.location).contains(place, autoescape=True)
                        for place in places
                    )
                )
            )
        else:
            accepted = COMPATIBLE_FOR_MANDATORY.get(field, {}).get(value, [value])
            query = query.where(
                func.lower(getattr(Vehicle, field)).in_([v.casefold() for v in accepted])
            )
    return query


def passes_fuel_exclusion(car, preferences: FinderRequest):
    """Unlisted fuel passes a hard exclusion only with model-reference proof."""
    if not preferences.exclude_fuels or car.fuel_type is not None:
        return True
    possible = reference_values(car, "fuel_type", model_key)
    return possible is not None and not possible & set(preferences.exclude_fuels)


def find_matches(db: Session, preferences: FinderRequest):
    """Rank active listings for validated preferences. Shared by the finder and the AI advisor.

    Returns (best, near, ranked, truncated, candidates_considered, serialize).
    """
    assert preferences.max_budget is not None
    query = eligible_query(preferences)
    db.execute(text("SET LOCAL statement_timeout = '2000ms'"))
    cars = bounded_rows(
        db,
        query.order_by(
            func.abs(Vehicle.price_nzd - preferences.max_budget), Vehicle.id
        ).limit(CANDIDATE_LIMIT + 1),
    )
    truncated = len(cars) > CANDIDATE_LIMIT
    cars = [car for car in cars if passes_fuel_exclusion(car, preferences)]
    ranked = [rank(car, preferences) for car in cars[:CANDIDATE_LIMIT]]
    best = sorted(
        (item for item in ranked if not item.over_budget),
        key=lambda item: sorted_key(item, preferences.sort_by),
    )[: preferences.limit]
    near = (
        sorted(
            (item for item in ranked if item.over_budget),
            key=lambda item: sorted_key(item, preferences.sort_by),
        )[: preferences.limit]
        if preferences.include_near_matches
        else []
    )
    ids = [item.car.id for item in best + near]
    covers = {}
    if ids:
        photos = bounded_rows(
            db,
            select(VehicleImage)
            .join(Vehicle, Vehicle.id == VehicleImage.vehicle_id)
            .where(VehicleImage.vehicle_id.in_(ids), Vehicle.listing_status == "active")
            .order_by(
                VehicleImage.is_cover.desc(), VehicleImage.position, VehicleImage.id
            )
            .limit(len(ids) * 10),
        )
        for photo in photos:
            if photo.vehicle_id not in covers and re.fullmatch(
                r"[0-9a-f]{32}\.jpg", photo.filename
            ):
                covers[photo.vehicle_id] = f"/uploads/vehicles/{photo.filename}"

    def serialize(item):
        car = item.car
        return {
            "vehicle": {
                key: (
                    public_label(getattr(car, key))
                    if key in {"model", "variant"}
                    else getattr(car, key)
                )
                for key in [
                    "id",
                    "make",
                    "model",
                    "year",
                    "variant",
                    "price_nzd",
                    "mileage_km",
                    "location",
                    "body_type",
                    "fuel_type",
                    "transmission",
                    "drivetrain",
                    "seats",
                    "engine_cc",
                    "condition",
                    "exterior_colour",
                    "vehicle_origin",
                ]
            },
            "photo_url": covers.get(car.id),
            "listing_url": f"/cars/{car.id}",
            "is_demo": demo_listing(car),
            "score": item.score,
            "known_fit": item.known_fit,
            "score_breakdown": item.breakdown,
            "budget_headroom_nzd": max(0, preferences.max_budget - car.price_nzd),
            "evidence_coverage": item.coverage,
            "reasons": item.reasons,
            "unmet_preferences": item.unmet,
            "unknown_preferences": item.unknown,
            "over_budget_nzd": item.over_budget,
            "all_preferences_satisfied": not (item.unmet or item.unknown),
        }

    return best, near, ranked, truncated, min(len(cars), CANDIDATE_LIMIT), serialize


@router.post("/cars")
def recommend_cars(
    payload: FinderRequest, request: Request, db: Session = Depends(get_db)
):
    auth_rate_limit(request, "car_finder_ip", 30, 60)
    try:
        preferences, interpretation, notes = interpret_request(payload, db, request)
        inferred = interpretation.inferred
    except ValidationError:
        raise HTTPException(
            422,
            "The interpreted preferences are outside the supported limits. Adjust the text or use the filters.",
        ) from None
    except ValueError:
        raise HTTPException(
            503,
            "Only the free rules provider is available. No external AI service was called.",
        ) from None
    assert preferences.max_budget is not None
    best, near, ranked, truncated, considered, serialize = find_matches(db, preferences)
    if truncated:
        notes.append(
            "Ranking is limited to the 2,000 eligible listings closest to the budget. Narrow your mandatory filters for more specific results."
        )
    return {
        "provider": interpretation.provider,
        "scoring_version": SCORING_VERSION,
        "reference_version": REFERENCE_VERSION,
        "preferences": preferences.model_dump(exclude={"text"}),
        **interpretation_payload(interpretation),
        "notes": notes,
        "candidate_limit_reached": truncated,
        "candidates_considered": considered,
        "insights": summarise(best, preferences),
        "matches": [serialize(item) for item in best],
        "near_matches": [serialize(item) for item in near],
        "relaxation_options": (
            (
                [
                    {
                        "field": field,
                        "label": (
                            f"Review the {'year' if field == 'min_year' else 'seating'} requirement in your description"
                            if field in inferred.get("mandatory", [])
                            else f"Treat {field.replace('_',' ')} as a preference"
                        ),
                        "action": (
                            "edit_text"
                            if field in inferred.get("mandatory", [])
                            else "soften"
                        ),
                    }
                    for field in preferences.mandatory
                ]
                + (
                    [
                        {
                            "field": "include_near_matches",
                            "label": "Check up to 10% above budget",
                            "action": "near",
                        }
                    ]
                    if not preferences.include_near_matches
                    else []
                )
            )
            if not best
            else []
        ),
        "summary": {
            "within_budget": sum(not item.over_budget for item in ranked),
            "over_budget": sum(bool(item.over_budget) for item in ranked),
        },
        "empty_message": (
            None
            if best
            else "No active REVV listings meet these hard requirements. Try a different budget or relax a mandatory filter."
        ),
    }


SIMILAR_LIMIT = 200


@router.get("/similar/{car_id}")
def similar_cars(car_id: int, db: Session = Depends(get_db), limit: int = 4):
    """Active listings closest to one car, using the same transparent scoring.

    Public and read-only, like the listing pages themselves. Bounded candidate pool.
    """
    limit = max(1, min(limit, 8))
    car = db.get(Vehicle, car_id)
    if car is None or car.listing_status != "active":
        raise HTTPException(404, "Vehicle not found")
    preferences = FinderRequest(
        max_budget=max(1000, round(car.price_nzd * 1.2)),
        min_budget=round(car.price_nzd * 0.6),
        body_type=car.body_type,
        fuel_type=car.fuel_type,
        transmission=car.transmission,
        min_year=car.year - 3,
        # The same model is the strongest "similar" signal; same make is a light one.
        makes=[car.make],
        models=[public_label(car.model)],
        criterion_importance={"models": 3, "makes": 1},
    )
    db.execute(text("SET LOCAL statement_timeout = '2000ms'"))
    candidates = bounded_rows(
        db,
        select(Vehicle)
        .where(
            Vehicle.listing_status == "active",
            Vehicle.id != car.id,
            Vehicle.price_nzd.between(preferences.min_budget, preferences.max_budget),
        )
        .order_by(func.abs(Vehicle.price_nzd - car.price_nzd), Vehicle.id)
        .limit(SIMILAR_LIMIT),
    )
    ranked = sorted((rank(c, preferences) for c in candidates), key=sort_key)[:limit]
    ids = [item.car.id for item in ranked]
    covers = {}
    if ids:
        for photo in bounded_rows(
            db,
            select(VehicleImage)
            .where(VehicleImage.vehicle_id.in_(ids))
            .order_by(VehicleImage.is_cover.desc(), VehicleImage.position, VehicleImage.id)
            .limit(len(ids) * 10),
        ):
            if photo.vehicle_id not in covers and re.fullmatch(r"[0-9a-f]{32}\.jpg", photo.filename):
                covers[photo.vehicle_id] = f"/uploads/vehicles/{photo.filename}"
    return {
        "vehicle_id": car.id,
        "basis": {key: value for key, value in {
            "price_band": [preferences.min_budget, preferences.max_budget],
            "body_type": car.body_type, "fuel_type": car.fuel_type,
            "transmission": car.transmission, "min_year": preferences.min_year,
        }.items() if value is not None},
        "similar": [
            {
                "id": item.car.id,
                "title": f"{item.car.year} {item.car.make} {public_label(item.car.model)}",
                "price_nzd": item.car.price_nzd,
                "mileage_km": item.car.mileage_km,
                "location": item.car.location,
                "is_demo": demo_listing(item.car),
                "score": item.score,
                "photo_url": covers.get(item.car.id),
                "listing_url": f"/cars/{item.car.id}",
            }
            for item in ranked
        ],
    }
