"""Saved Smart Car Finder searches with in-app "new matches" counts."""

from urllib.parse import parse_qs

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import Vehicle
from app.models.user import User
from app.recommendations.schemas import FinderRequest
from app.routes.auth import get_current_user
from app.routes.recommendations import bounded_rows, eligible_query, passes_fuel_exclusion
from app.security import auth_rate_limit

router = APIRouter(prefix="/api/v1/saved-searches", tags=["Saved searches"])
MAX_SEARCHES = 20
SCALARS = {
    "max": "max_budget", "min": "min_budget", "body": "body_type", "fuel": "fuel_type",
    "trans": "transmission", "drive": "drivetrain", "loc": "location", "year": "min_year",
    "km": "max_mileage", "seats": "min_seats", "sort": "sort_by",
}
LISTS = {"mk": "makes", "md": "models", "xmk": "exclude_makes", "xfuel": "exclude_fuels", "must": "mandatory"}


def get_db():
    with SessionLocal() as db:
        yield db


def preferences_from_query(query: str) -> FinderRequest:
    """The same structured URL format as shareable finder links. No free text."""
    params = {key: values[0] for key, values in parse_qs(query, max_num_fields=40).items()}
    data: dict = {}
    for key, field in SCALARS.items():
        if params.get(key):
            data[field] = params[key]
    for key, field in LISTS.items():
        if params.get(key):
            data[field] = [item for item in params[key].split(",") if item][:12]
    if params.get("nodemo") == "1":
        data["exclude_demo"] = True
    if params.get("near") == "1":
        data["include_near_matches"] = True
    preferences = FinderRequest.model_validate(data)
    if preferences.max_budget is None:
        raise ValueError("A saved search needs a maximum budget")
    for field in preferences.mandatory:
        if getattr(preferences, field) in (None, [], ""):
            raise ValueError("Mandatory filter without a value")
    return preferences


class SaveIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=80)
    query: str = Field(min_length=1, max_length=2000)

    @field_validator("name", "query")
    @classmethod
    def clean(cls, value):
        if any(ord(c) < 32 for c in value):
            raise ValueError("Unsupported control character")
        return value.strip().lstrip("?")


def new_matches(db: Session, preferences: FinderRequest, after_id: int) -> int:
    rows = bounded_rows(
        db, eligible_query(preferences).where(Vehicle.id > after_id).order_by(Vehicle.id).limit(500)
    )
    return sum(passes_fuel_exclusion(car, preferences) for car in rows)


def owned(db: Session, search_id: int, user: User):
    row = db.execute(
        text("SELECT id, name, query, last_seen_vehicle_id, created_at, checked_at "
             "FROM saved_searches WHERE id = :id AND user_id = :user"),
        {"id": search_id, "user": user.id},
    ).mappings().first()
    if row is None:
        raise HTTPException(404, "Saved search not found")
    return row


@router.get("")
def list_searches(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.execute(
        text("SELECT id, name, query, last_seen_vehicle_id, created_at, checked_at "
             "FROM saved_searches WHERE user_id = :user ORDER BY created_at DESC"),
        {"user": user.id},
    ).mappings().all()
    db.execute(text("SET LOCAL statement_timeout = '2000ms'"))
    result = []
    for row in rows:
        try:
            count = new_matches(db, preferences_from_query(row["query"]), row["last_seen_vehicle_id"])
        except (ValueError, ValidationError):
            count = None
        result.append({**{k: row[k] for k in ("id", "name", "query", "created_at", "checked_at")}, "new_matches": count})
    return {"searches": result}


@router.post("", status_code=201)
def save_search(payload: SaveIn, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    auth_rate_limit(request, "saved_search_ip", 30, 3600, str(user.id))
    try:
        preferences_from_query(payload.query)
    except (ValueError, ValidationError):
        raise HTTPException(422, "Run a search with a maximum budget before saving it.") from None
    total = db.execute(text("SELECT COUNT(*) FROM saved_searches WHERE user_id = :user"), {"user": user.id}).scalar_one()
    if total >= MAX_SEARCHES:
        raise HTTPException(409, f"You can keep up to {MAX_SEARCHES} saved searches. Delete one first.")
    newest = db.scalar(select(func.coalesce(func.max(Vehicle.id), 0)))
    row = db.execute(
        text("INSERT INTO saved_searches (user_id, name, query, last_seen_vehicle_id) "
             "VALUES (:user, :name, :query, :seen) RETURNING id"),
        {"user": user.id, "name": payload.name, "query": payload.query, "seen": newest},
    ).first()
    db.commit()
    return {"id": row[0], "name": payload.name}


@router.post("/{search_id}/seen")
def mark_seen(search_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    owned(db, search_id, user)
    newest = db.scalar(select(func.coalesce(func.max(Vehicle.id), 0)))
    db.execute(
        text("UPDATE saved_searches SET last_seen_vehicle_id = :seen, checked_at = NOW() "
             "WHERE id = :id AND user_id = :user"),
        {"seen": newest, "id": search_id, "user": user.id},
    )
    db.commit()
    return {"id": search_id, "new_matches": 0}


@router.delete("/{search_id}")
def delete_search(search_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    owned(db, search_id, user)
    db.execute(text("DELETE FROM saved_searches WHERE id = :id AND user_id = :user"), {"id": search_id, "user": user.id})
    db.commit()
    return {"deleted": search_id}
