"""Dealer accounts: apply, admin verification, and the dealer-only gate.

POST  /api/v1/dealer/apply              signed-in user applies (or re-applies after a rejection)
GET   /api/v1/dealer/status             the caller's own application/approval
GET   /api/v1/admin/dealers             admin: applications by status
PATCH /api/v1/admin/dealers/{user_id}   admin: approve, reject or suspend

Only an APPROVED dealer passes `require_dealer`. Admins review; nobody can
approve themselves. The trader number is the NZ Motor Vehicle Traders Register
number (M followed by digits), which the admin checks on the public register.
"""

import logging
import re
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.user import User
from app.routes.auth import get_current_user
from app.security import auth_rate_limit, verify_write_origin

router = APIRouter(tags=["Dealers"])
log = logging.getLogger("revv.dealers")

REGIONS = (
    "Northland", "Auckland", "Waikato", "Bay of Plenty", "Gisborne", "Hawke's Bay", "Taranaki",
    "Manawatū-Whanganui", "Wellington", "Tasman", "Nelson", "Marlborough", "West Coast",
    "Canterbury", "Otago", "Southland",
)


def get_db():
    with SessionLocal() as db:
        yield db


def _plain(value: str, limit: int) -> str:
    value = " ".join(value.split())
    if any(ord(char) < 32 for char in value):
        raise ValueError("Unsupported control character")
    return value[:limit]


class DealerApplication(BaseModel):
    model_config = ConfigDict(extra="forbid")
    business_name: str = Field(min_length=2, max_length=120)
    trader_number: str = Field(min_length=7, max_length=12)
    region: str
    contact_phone: str = Field(default="", max_length=30)

    @field_validator("business_name")
    @classmethod
    def clean_name(cls, value):
        value = _plain(value, 120)
        if len(value) < 2:
            raise ValueError("Enter your business name")
        return value

    @field_validator("trader_number")
    @classmethod
    def clean_trader(cls, value):
        value = value.strip().upper().replace(" ", "")
        if not re.fullmatch(r"M[0-9]{6,9}", value):
            raise ValueError("Enter your Motor Vehicle Traders Register number, e.g. M123456")
        return value

    @field_validator("region")
    @classmethod
    def known_region(cls, value):
        if value not in REGIONS:
            raise ValueError("Choose a region from the list")
        return value

    @field_validator("contact_phone")
    @classmethod
    def clean_phone(cls, value):
        value = value.strip()
        if value and not re.fullmatch(r"\+?[0-9 ()-]{6,30}", value):
            raise ValueError("Enter a phone number using digits, spaces, brackets or +")
        return value


class DealerReview(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["approved", "rejected", "suspended"]
    note: str = Field(default="", max_length=500)

    @field_validator("note")
    @classmethod
    def clean_note(cls, value):
        return _plain(value, 500)


PROFILE_COLUMNS = "user_id, business_name, trader_number, region, contact_phone, status, admin_note, applied_at, reviewed_at"


def dealer_profile(db: Session, user_id: int) -> dict | None:
    row = db.execute(
        text(f"SELECT {PROFILE_COLUMNS} FROM dealer_profiles WHERE user_id = :user"), {"user": user_id}
    ).mappings().first()
    return dict(row) if row else None


def is_dealer(db: Session, user: User | None) -> bool:
    if user is None:
        return False
    profile = dealer_profile(db, user.id)
    return bool(profile and profile["status"] == "approved")


def require_dealer(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> User:
    """Dependency: an approved dealer (admins too, so they can support dealers)."""
    if user.role == "admin" or is_dealer(db, user):
        return user
    raise HTTPException(403, "This is a dealer feature. Apply for a dealer account to use it.")


def public_dealer(db: Session, owner_id: int | None) -> dict | None:
    """The verified-dealer badge shown on a listing: business name and region only."""
    if owner_id is None:
        return None
    row = db.execute(
        text("SELECT business_name, region FROM dealer_profiles WHERE user_id = :user AND status = 'approved'"),
        {"user": owner_id},
    ).mappings().first()
    return {"business_name": row["business_name"], "region": row["region"], "verified": True} if row else None


def _own_view(profile: dict | None) -> dict:
    if profile is None:
        return {"status": "none", "profile": None, "regions": list(REGIONS)}
    shown = {key: profile[key] for key in ("business_name", "trader_number", "region", "contact_phone", "applied_at", "reviewed_at")}
    # The admin's note is only shown when it explains a decision.
    shown["note"] = profile["admin_note"] if profile["status"] in {"rejected", "suspended"} else ""
    return {"status": profile["status"], "profile": shown, "regions": list(REGIONS)}


@router.get("/api/v1/dealer/status")
def dealer_status(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _own_view(dealer_profile(db, user.id))


@router.post("/api/v1/dealer/apply", status_code=201)
def apply(payload: DealerApplication, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    verify_write_origin(request)
    auth_rate_limit(request, "dealer_apply_user", 5, 86400, identity=str(user.id))
    current = dealer_profile(db, user.id)
    if current and current["status"] in {"pending", "approved"}:
        raise HTTPException(409, "You already have a dealer application or account.")
    if current and current["status"] == "suspended":
        raise HTTPException(403, "This dealer account is suspended. Contact REVV support.")
    values = {**payload.model_dump(), "user": user.id}
    try:
        if current:  # re-applying after a rejection
            db.execute(text(
                """UPDATE dealer_profiles SET business_name = :business_name, trader_number = :trader_number,
                       region = :region, contact_phone = :contact_phone, status = 'pending', admin_note = '',
                       applied_at = NOW(), reviewed_at = NULL, reviewed_by = NULL
                   WHERE user_id = :user"""
            ), values)
        else:
            db.execute(text(
                """INSERT INTO dealer_profiles (user_id, business_name, trader_number, region, contact_phone)
                   VALUES (:user, :business_name, :trader_number, :region, :contact_phone)"""
            ), values)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "That trader number is already used by another REVV dealer account.") from None
    log.info("event=dealer_applied user_id=%d", user.id)
    return _own_view(dealer_profile(db, user.id))


def _require_admin(user: User):
    if user.role != "admin":
        raise HTTPException(403, "Administrator access required")


@router.get("/api/v1/admin/dealers")
def list_dealers(
    status: Literal["pending", "approved", "rejected", "suspended"] = "pending",
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _require_admin(user)
    rows = db.execute(text(
        f"""SELECT d.{PROFILE_COLUMNS.replace(', ', ', d.')}, u.full_name, u.email
            FROM dealer_profiles d JOIN users u ON u.id = d.user_id
            WHERE d.status = :status AND u.deleted_at IS NULL
            ORDER BY d.applied_at LIMIT 200"""
    ), {"status": status}).mappings().all()
    return {"data": [dict(row) for row in rows]}


@router.patch("/api/v1/admin/dealers/{user_id}")
def review_dealer(
    user_id: int,
    payload: DealerReview,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verify_write_origin(request)
    _require_admin(user)
    if user_id == user.id:
        raise HTTPException(403, "You can't review your own dealer application.")
    profile = dealer_profile(db, user_id)
    if profile is None:
        raise HTTPException(404, "Dealer application not found")
    allowed = {"pending": {"approved", "rejected"}, "approved": {"suspended"}, "suspended": {"approved"}, "rejected": set()}
    if payload.status not in allowed[profile["status"]]:
        raise HTTPException(409, f"A {profile['status']} application can't be changed to {payload.status}.")
    try:
        db.execute(text(
            """UPDATE dealer_profiles SET status = :status, admin_note = :note, reviewed_at = NOW(), reviewed_by = :admin
               WHERE user_id = :user"""
        ), {"status": payload.status, "note": payload.note, "admin": user.id, "user": user_id})
        db.commit()
    except IntegrityError:  # re-approving a suspended dealer whose number is now live elsewhere
        db.rollback()
        raise HTTPException(409, "That trader number is already used by another live dealer account.") from None
    log.info("event=dealer_reviewed user_id=%d status=%s", user_id, payload.status)
    return {"user_id": user_id, "status": payload.status}
