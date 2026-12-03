"""Buyer-facing AI and estimates.

POST /api/v1/cars/{id}/ask                     question about one listing, grounded in its fields
GET  /api/v1/cars/{id}/ownership-cost          total cost of ownership estimate (rules only)
POST /api/v1/saved-searches/interpret          plain-English alert -> saved-search filters (preview only)
POST /api/v1/cars/compare-insight              2-3 listings: cost of ownership, leaders, trade-off summary

All routes need a signed-in session (they cost compute and, for /ask, model
spend). Listings must be active, except that the listing's owner or an admin
may use them on their own draft. Writes check the request origin. All routes are
rate limited per user and per address. Nothing here stores the question or text.
"""

from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy.orm import Session

from app.ai.compare import compare as compare_cars
from app.ai.listing_qa import ask as ask_listing
from app.ai.metered import metered_interpreter
from app.analytics import ownership
from app.database import SessionLocal
from app.models import Vehicle
from app.models.user import User
from app.recommendations.schemas import FinderRequest
from app.routes.auth import get_current_user
from app.routes.saved_searches import LISTS, SCALARS, new_matches
from app.security import auth_rate_limit, verify_write_origin

router = APIRouter(tags=["REVV Buyer AI"])


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def visible_listing(db: Session, vehicle_id: int, user: User) -> Vehicle:
    car = db.get(Vehicle, vehicle_id)
    if car is None:
        raise HTTPException(404, "Vehicle not found")
    if car.listing_status != "active" and user.role != "admin" and car.owner_id != user.id:
        raise HTTPException(404, "Vehicle not found")
    return car


def _clean(value: str) -> str:
    if any(ord(char) < 32 and char not in "\n\r\t" for char in value):
        raise ValueError("Unsupported control character")
    return value.strip()


class AskIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=3, max_length=300)

    @field_validator("question")
    @classmethod
    def clean(cls, value):
        return _clean(value)


NOTES = {
    "off": None,
    "budget": "REVV's AI has reached today's limit, so this answer comes straight from the listing details.",
    "rejected": "The AI answer didn't pass REVV's accuracy check, so this answer comes straight from the listing details.",
    "error": "REVV's AI is unavailable right now, so this answer comes straight from the listing details.",
}


@router.post("/api/v1/cars/{vehicle_id}/ask")
def ask_about_listing(
    vehicle_id: int,
    payload: AskIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)
    auth_rate_limit(request, "listing_qa_ip", 30, 60)
    auth_rate_limit(request, "listing_qa_user", 40, 3600, identity=str(user.id))
    car = visible_listing(db, vehicle_id, user)
    answer = ask_listing(db, car, payload.question)
    return {
        "answer": answer.text,
        "provider": answer.provider,
        "notice": NOTES.get(answer.fallback_reason or ""),
        "fields_used": answer.fields_used,
        "not_recorded": answer.not_recorded,
        "suggested_questions": answer.suggested_questions,
        "grounding": "Answers use only this listing's recorded details, not the seller's description. Always confirm with the seller.",
    }


@router.get("/api/v1/cars/{vehicle_id}/ownership-cost")
def ownership_cost(
    vehicle_id: int,
    request: Request,
    km_per_year: int = Query(12_000, ge=2_000, le=60_000),
    years: int = Query(3, ge=1, le=5),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    auth_rate_limit(request, "ownership_cost_user", 120, 60, identity=str(user.id))
    car = visible_listing(db, vehicle_id, user)
    result = ownership.estimate(
        ownership.Car(car.year, car.price_nzd, car.mileage_km, car.fuel_type, car.body_type, car.engine_cc),
        km_per_year,
        years,
    )
    return {"vehicle_id": vehicle_id, **result}


class InterpretAlertIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=3, max_length=500)

    @field_validator("text")
    @classmethod
    def clean(cls, value):
        return _clean(value)


REVERSE_SCALARS = {field: key for key, field in SCALARS.items()}
REVERSE_LISTS = {field: key for key, field in LISTS.items()}
LABELS = {
    "max_budget": "Up to ${:,}", "min_budget": "From ${:,}", "body_type": "{}", "fuel_type": "{}",
    "transmission": "{}", "drivetrain": "{}", "location": "Near {}", "min_year": "{} or newer",
    "max_mileage": "Up to {:,} km", "min_seats": "{}+ seats",
}


def query_for(preferences: FinderRequest) -> tuple[str, list[str]]:
    """The saved-search URL format (same as shareable finder links) and readable chips."""
    params: dict[str, str] = {}
    chips: list[str] = []
    data = preferences.model_dump()
    for field, key in REVERSE_SCALARS.items():
        value = data.get(field)
        if value in (None, "") or (field == "sort_by" and value == "match"):
            continue
        params[key] = str(value)
        if field in LABELS:
            chips.append(LABELS[field].format(value))
    for field, key in REVERSE_LISTS.items():
        values = data.get(field) or []
        if values:
            params[key] = ",".join(str(v) for v in values)
            if field in {"makes", "models"}:
                chips.append(" or ".join(values))
            elif field in {"exclude_makes", "exclude_fuels"}:
                chips.append("Not " + ", ".join(values))
    if preferences.exclude_demo:
        params["nodemo"] = "1"
    return urlencode(params), chips


@router.post("/api/v1/saved-searches/interpret")
def interpret_alert(
    payload: InterpretAlertIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Preview only: the client saves it with the normal POST /api/v1/saved-searches."""
    verify_write_origin(request)
    auth_rate_limit(request, "alert_interpret_ip", 20, 60)
    auth_rate_limit(request, "alert_interpret_user", 60, 3600, identity=str(user.id))
    interpreter, cap_note = metered_interpreter(db, "alert_interpreter")
    notes: list[str] = [cap_note] if cap_note else []
    interpretation = interpreter.interpret(payload.text)
    inferred = {key: value for key, value in interpretation.inferred.items() if key not in {"priorities", "criterion_importance"}}
    inferred["exclude_demo"] = True  # alerts are for real cars
    try:
        preferences = FinderRequest.model_validate(inferred)
    except ValidationError:
        raise HTTPException(422, "REVV couldn't turn that into search filters. Try naming a budget, make or body type.") from None
    if preferences.max_budget is None:
        raise HTTPException(422, "Include a maximum budget, for example “under $25k”, so REVV knows which cars to alert you about.")
    for field in list(preferences.mandatory):
        if getattr(preferences, field) in (None, [], ""):
            preferences.mandatory.remove(field)
    query, chips = query_for(preferences)
    unsupported = [item.get("concept") for item in interpretation.unsupported if item.get("concept")]
    if unsupported:
        notes.append(f"REVV listings don't record: {', '.join(unsupported)}. Those parts weren't used.")
    return {
        "query": query,
        "chips": chips,
        # Built from the filters, never the typed text: free-text descriptions are not stored.
        "suggested_name": (" · ".join(chips[:3]) or "My REVV alert")[:60],
        "matching_now": new_matches(db, preferences, 0),
        "provider": interpretation.provider,
        "notes": notes + interpretation.notes[:3],
        "saved": False,
    }


class CompareIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    vehicle_ids: list[int] = Field(min_length=2, max_length=3)
    km_per_year: int = Field(12_000, ge=2_000, le=60_000)
    years: int = Field(3, ge=1, le=5)

    @field_validator("vehicle_ids")
    @classmethod
    def distinct(cls, value):
        if len(set(value)) != len(value):
            raise ValueError("Choose different listings")
        return value


COMPARE_NOTES = {
    "budget": "REVV's AI has reached today's limit, so this summary uses REVV's rules.",
    "rejected": "The AI summary didn't pass REVV's accuracy check, so this summary uses REVV's rules.",
    "error": "REVV's AI is unavailable right now, so this summary uses REVV's rules.",
}


@router.post("/api/v1/cars/compare-insight")
def compare_insight(
    payload: CompareIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)
    auth_rate_limit(request, "compare_insight_ip", 20, 60)
    auth_rate_limit(request, "compare_insight_user", 60, 3600, identity=str(user.id))
    cars = [visible_listing(db, vehicle_id, user) for vehicle_id in payload.vehicle_ids]
    result = compare_cars(db, cars, payload.km_per_year, payload.years)
    return {
        "cars": result.cars,
        "leaders": result.leaders,
        "summary": result.summary,
        "provider": result.provider,
        "notice": COMPARE_NOTES.get(result.fallback_reason or ""),
        "km_per_year": payload.km_per_year,
        "years": payload.years,
        "assumptions": result.assumptions,
        "disclaimer": "Estimates from recorded listing details and typical NZ costs. Not a quote, a valuation or advice on which car to buy.",
    }
