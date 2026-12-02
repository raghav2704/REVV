"""Listing reports: signed-in users flag a public listing; admins review them."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import Vehicle
from app.models.user import User
from app.routes.auth import get_current_user
from app.security import auth_rate_limit

router = APIRouter(tags=["Listing reports"])

Reason = Literal["misleading", "wrong_price", "already_sold", "scam", "offensive", "other"]


def get_db():
    with SessionLocal() as db:
        yield db


class ReportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason: Reason
    details: str = Field(default="", max_length=1000)

    @field_validator("details")
    @classmethod
    def clean(cls, value):
        if any(ord(c) < 32 and c not in "\n\r\t" for c in value):
            raise ValueError("Unsupported control character")
        return value.strip()


class ReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["reviewed", "dismissed"]


@router.post("/api/v1/cars/{car_id}/report", status_code=201)
def report_listing(
    car_id: int,
    payload: ReportIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    auth_rate_limit(request, "listing_report_ip", 10, 3600, str(user.id))
    car = db.get(Vehicle, car_id)
    if car is None or car.listing_status != "active":
        raise HTTPException(404, "Vehicle not found")
    if car.owner_id == user.id:
        raise HTTPException(400, "You can’t report your own listing.")
    try:
        db.execute(
            text("INSERT INTO listing_reports (vehicle_id, reporter_id, reason, details) "
                 "VALUES (:vehicle, :reporter, :reason, :details)"),
            {"vehicle": car_id, "reporter": user.id, "reason": payload.reason, "details": payload.details},
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "You’ve already reported this listing. Our team will review it.") from None
    return {"message": "Thanks. Our team will review this listing."}


def require_admin(user: User):
    if user.role != "admin":
        raise HTTPException(403, "Administrator access required")


@router.get("/api/v1/admin/reports")
def list_reports(db: Session = Depends(get_db), user: User = Depends(get_current_user), status: str = "open"):
    require_admin(user)
    if status not in {"open", "reviewed", "dismissed"}:
        raise HTTPException(422, "Unknown status")
    rows = db.execute(
        text("SELECT r.id, r.vehicle_id, r.reason, r.details, r.status, r.created_at, "
             "v.year, v.make, v.model, v.listing_status "
             "FROM listing_reports r JOIN vehicles v ON v.id = r.vehicle_id "
             "WHERE r.status = :status ORDER BY r.created_at DESC LIMIT 200"),
        {"status": status},
    ).mappings().all()
    # Reporter identity is deliberately not exposed in the queue.
    return {"reports": [dict(row) for row in rows]}


@router.patch("/api/v1/admin/reports/{report_id}")
def review_report(
    report_id: int,
    payload: ReviewIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    require_admin(user)
    result = db.execute(
        text("UPDATE listing_reports SET status = :status, reviewed_at = NOW(), reviewed_by = :admin "
             "WHERE id = :id AND status = 'open'"),
        {"status": payload.status, "admin": user.id, "id": report_id},
    )
    if result.rowcount == 0:
        db.rollback()
        raise HTTPException(404, "Open report not found")
    db.commit()
    return {"id": report_id, "status": payload.status}
