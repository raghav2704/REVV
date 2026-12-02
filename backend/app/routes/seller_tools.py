"""Seller analytics and seller AI tools.

GET  /api/v1/seller/analytics?days=30                     the caller's own portfolio
GET  /api/v1/seller/listings/{id}/analytics?days=30       one listing (owner or admin)
GET  /api/v1/seller/listings/{id}/pricing                  price guidance (owner or admin)
POST /api/v1/seller/listings/{id}/description-draft        draft description (owner or admin)

Every route needs a signed-in session. Listing routes check ownership on the
server (admins may inspect any listing), returning 404 for unknown listings and
403 for listings owned by someone else, as the listing edit routes do. The POST
checks the request origin like every other write. All routes are rate limited.
Nothing here reveals who viewed, watched or enquired about a listing.
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy.orm import Session

from app.ai.listing_writer import write_description
from app.analytics import metrics, pricing
from app.database import SessionLocal
from app.models import Vehicle
from app.models.user import User
from app.routes.auth import get_current_user
from app.security import auth_rate_limit, verify_write_origin

router = APIRouter(prefix="/api/v1/seller", tags=["REVV Seller Tools"])


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def owned_listing_row(db: Session, vehicle_id: int, user: User) -> dict:
    row = metrics.listing_row(db, vehicle_id)
    if row is None:
        raise HTTPException(404, "Vehicle not found")
    if user.role != "admin" and row["owner_id"] != user.id:
        raise HTTPException(403, "You do not have permission to manage this listing")
    return row


def _range(days: int) -> int:
    if days not in metrics.ALLOWED_RANGES:
        raise HTTPException(422, f"days must be one of {', '.join(map(str, metrics.ALLOWED_RANGES))}")
    return days


@router.get("/analytics")
def seller_analytics(
    request: Request,
    days: int = Query(30),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    auth_rate_limit(request, "seller_analytics_user", 120, 60, identity=str(user.id))
    return metrics.portfolio(db, user.id, _range(days))


@router.get("/listings/{vehicle_id}/analytics")
def listing_analytics(
    vehicle_id: int,
    request: Request,
    days: int = Query(30),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    auth_rate_limit(request, "seller_analytics_user", 120, 60, identity=str(user.id))
    row = owned_listing_row(db, vehicle_id, user)
    return metrics.single_listing(db, row, _range(days))


@router.get("/listings/{vehicle_id}/pricing")
def listing_pricing(
    vehicle_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    auth_rate_limit(request, "seller_pricing_user", 60, 60, identity=str(user.id))
    row = owned_listing_row(db, vehicle_id, user)
    return pricing.guidance(pricing.to_listing(row), pricing.active_pool(db))


class DescriptionDraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tone: Literal["standard", "short"] = "standard"


FALLBACK_NOTES = {
    "off": None,
    "budget": "REVV's AI writer has reached today's limit, so this draft uses the standard template.",
    "rejected": "The AI draft didn't pass REVV's accuracy check, so this draft uses the standard template.",
    "error": "The AI writer is unavailable right now, so this draft uses the standard template.",
}


@router.post("/listings/{vehicle_id}/description-draft")
def description_draft(
    vehicle_id: int,
    request: Request,
    payload: DescriptionDraftRequest | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)
    auth_rate_limit(request, "listing_writer_ip", 20, 60)
    auth_rate_limit(request, "listing_writer_user", 30, 3600, identity=str(user.id))
    owned_listing_row(db, vehicle_id, user)
    car = db.get(Vehicle, vehicle_id)
    draft = write_description(db, car, (payload or DescriptionDraftRequest()).tone)
    return {
        "draft": draft.text,
        "provider": draft.provider,
        "notice": FALLBACK_NOTES.get(draft.fallback_reason or ""),
        "missing_fields": draft.missing,
        "warnings": draft.warnings,
        "review_required": True,
        "guidance": (
            "Draft only. Check every detail against the car, add anything you know that REVV doesn't "
            "record (service history, extras, condition), then save it to your listing."
        ),
    }
