"""Seller analytics and seller AI tools.

GET  /api/v1/seller/analytics?days=30                     the caller's own portfolio
GET  /api/v1/seller/listings/{id}/analytics?days=30       one listing (owner or admin)
GET  /api/v1/seller/listings/{id}/pricing                  price guidance (owner or admin)
POST /api/v1/seller/listings/{id}/description-draft        draft description (owner or admin)
POST /api/v1/seller/inventory-review                        reprice / fix / hold review of the caller's stock
POST /api/v1/seller/conversations/{id}/reply-draft          reply draft for the conversation's seller only
POST /api/v1/seller/ask                                     plain-English question about the caller's own figures

Every route needs a signed-in session. Listing routes check ownership on the
server (admins may inspect any listing), returning 404 for unknown listings and
403 for listings owned by someone else, as the listing edit routes do. The POST
checks the request origin like every other write. All routes are rate limited.
Nothing here reveals who viewed, watched or enquired about a listing.
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.ai.dashboard_qa import EXAMPLES as DASHBOARD_EXAMPLES
from app.ai.dashboard_qa import answer as dashboard_answer
from app.ai.inventory import review as inventory_review_for
from app.ai.lead_reply import draft_reply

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


AI_NOTES = {
    "off": None,
    "budget": "REVV's AI has reached today's limit, so this uses the standard rules.",
    "rejected": "The AI text didn't pass REVV's accuracy check, so this uses the standard rules.",
    "error": "REVV's AI is unavailable right now, so this uses the standard rules.",
}


@router.post("/inventory-review")
def inventory_review(
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """The caller's own active listings only (an admin reviews their own stock too)."""
    verify_write_origin(request)
    auth_rate_limit(request, "inventory_review_ip", 10, 60)
    auth_rate_limit(request, "inventory_review_user", 30, 3600, identity=str(user.id))
    result = inventory_review_for(db, user.id)
    return {
        "recommendations": result.recommendations,
        "briefing": result.briefing,
        "provider": result.provider,
        "notice": AI_NOTES.get(result.fallback_reason or ""),
        "summary": result.summary,
        "disclaimer": (
            "Suggestions from your own listing figures and estimates from comparable REVV asking prices. "
            "REVV never changes your price: you decide."
        ),
    }


@router.post("/conversations/{conversation_id}/reply-draft")
def reply_draft(
    conversation_id: int,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Only the conversation's seller may draft. Admins are not participants and
    cannot read private messages here, matching the messaging routes."""
    verify_write_origin(request)
    auth_rate_limit(request, "reply_draft_ip", 20, 60)
    auth_rate_limit(request, "reply_draft_user", 60, 3600, identity=str(user.id))
    conversation = db.execute(
        text("SELECT id, vehicle_id, buyer_id, seller_id FROM conversations WHERE id = :id"),
        {"id": conversation_id},
    ).mappings().first()
    if conversation is None or user.id not in (conversation["buyer_id"], conversation["seller_id"]):
        raise HTTPException(404, "Conversation not found")
    if conversation["seller_id"] != user.id:
        raise HTTPException(403, "Only the seller can draft replies in this conversation")
    car = db.get(Vehicle, conversation["vehicle_id"])
    if car is None:
        raise HTTPException(404, "Vehicle not found")
    draft = draft_reply(db, car, dict(conversation))
    return {
        "draft": draft.text,
        "provider": draft.provider,
        "notice": AI_NOTES.get(draft.fallback_reason or ""),
        "topics": draft.topics,
        "placeholders": draft.placeholders,
        "review_required": True,
        "guidance": "Draft only: nothing has been sent. Fill in anything in [brackets], check every detail, then send.",
    }


class DashboardQuestion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(min_length=3, max_length=300)

    @field_validator("question")
    @classmethod
    def clean(cls, value):
        if any(ord(char) < 32 and char not in "\n\r\t" for char in value):
            raise ValueError("Unsupported control character")
        return value.strip()


@router.post("/ask")
def ask_dashboard(
    payload: DashboardQuestion,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Answers only from the caller's own listings (admins included: their own stock)."""
    verify_write_origin(request)
    auth_rate_limit(request, "dashboard_qa_ip", 20, 60)
    auth_rate_limit(request, "dashboard_qa_user", 60, 3600, identity=str(user.id))
    result = dashboard_answer(db, user.id, payload.question)
    return {
        "answer": result.text,
        "provider": result.provider,
        "notice": AI_NOTES.get(result.fallback_reason or ""),
        "intent": result.intent,
        "metric": result.metric,
        "rows": result.rows,
        "highlight_vehicle_ids": result.highlight_vehicle_ids,
        "examples": DASHBOARD_EXAMPLES,
    }
