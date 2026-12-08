"""Photo valuation for everyone signed in; trade-in appraisal for approved dealers.

POST   /api/v1/valuations                   photos (+ optional details) -> estimate
GET    /api/v1/dealer/appraisals            a dealer's saved appraisals
DELETE /api/v1/dealer/appraisals/{id}       remove one

Photos are processed in memory only. Daily limits: 5 valuations for members,
60 for dealers, on top of the shared daily AI spend cap.
"""

import json
import logging
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.ai.client import ClaudeUnavailable
from app.ai.config import settings
from app.ai.usage import BudgetExceeded
from app.ai.valuation import MAX_PHOTO_BYTES, MAX_PHOTOS, Details, InvalidPhoto, build_result, inspect_photos, prepare_photo
from app.database import SessionLocal
from app.models.user import User
from app.routes.auth import get_current_user
from app.routes.dealer_accounts import is_dealer, require_dealer
from app.security import auth_rate_limit, verify_write_origin

router = APIRouter(tags=["Valuation"])
log = logging.getLogger("revv.ai")
MEMBER_DAILY, DEALER_DAILY = 5, 60
MAX_SAVED_APPRAISALS = 500


def get_db():
    with SessionLocal() as db:
        yield db


def _optional_text(value: str | None, limit: int) -> str | None:
    value = " ".join((value or "").split())
    if any(ord(char) < 32 for char in value):
        raise HTTPException(422, "Unsupported characters in the vehicle details")
    return value[:limit] or None


def _optional_int(value: str | None, low: int, high: int, label: str) -> int | None:
    if value is None or not value.strip():
        return None
    try:
        number = int(value.strip().replace(",", ""))
    except ValueError:
        raise HTTPException(422, f"Enter the {label} as a whole number") from None
    if not low <= number <= high:
        raise HTTPException(422, f"The {label} must be between {low:,} and {high:,}")
    return number


@router.post("/api/v1/valuations")
async def value_from_photos(
    request: Request,
    photos: Annotated[list[UploadFile], File()],
    make: Annotated[str | None, Form()] = None,
    model: Annotated[str | None, Form()] = None,
    year: Annotated[str | None, Form()] = None,
    mileage_km: Annotated[str | None, Form()] = None,
    mode: Annotated[str, Form()] = "estimate",
    margin_pct: Annotated[str | None, Form()] = None,
    save_label: Annotated[str | None, Form()] = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verify_write_origin(request)
    if mode not in {"estimate", "trade_in"}:
        raise HTTPException(422, "Unknown valuation mode")
    dealer = user.role == "admin" or is_dealer(db, user)
    if mode == "trade_in" and not dealer:
        raise HTTPException(403, "Trade-in appraisal is a dealer feature. Apply for a dealer account to use it.")
    auth_rate_limit(request, "valuation_ip", 10, 60)
    auth_rate_limit(request, "valuation_user_day", DEALER_DAILY if dealer else MEMBER_DAILY, 86400, identity=str(user.id))

    if not photos or len(photos) > MAX_PHOTOS:
        raise HTTPException(422, f"Add between 1 and {MAX_PHOTOS} photos")
    current_year = datetime.now(timezone.utc).year
    details = Details(
        make=_optional_text(make, 60), model=_optional_text(model, 60),
        year=_optional_int(year, 1950, current_year + 1, "year"),
        mileage_km=_optional_int(mileage_km, 0, 2_000_000, "kilometres"),
    )
    trade_in = None
    if mode == "trade_in":
        margin = _optional_int(margin_pct, 0, 40, "target margin")
        trade_in = {"margin_pct": float(15 if margin is None else margin)}
    label = _optional_text(save_label, 80)

    prepared = []
    for upload in photos:
        raw = await upload.read(MAX_PHOTO_BYTES + 1)
        try:
            prepared.append(prepare_photo(raw))
        except InvalidPhoto as error:
            raise HTTPException(422, str(error)) from None

    inspection, ai_note = None, None
    if not settings().claude_enabled:
        ai_note = "AI photo inspection is off, so only the details you entered were used."
    else:
        try:
            inspection = inspect_photos(db, prepared)
        except BudgetExceeded:
            ai_note = "REVV's AI has reached today's limit, so only the details you entered were used."
        except ClaudeUnavailable:
            ai_note = "AI photo inspection is unavailable right now, so only the details you entered were used."
        except Exception as error:  # SDK, network or validation error: never fail the request
            db.rollback()
            log.warning("photo_valuation failed type=%s", type(error).__name__)
            ai_note = "The photos couldn't be inspected just now, so only the details you entered were used."
    prepared.clear()  # nothing about the photos outlives the request

    result = build_result(db, details, inspection, ai_note=ai_note, current_year=current_year, trade_in=trade_in)
    result["ai_used"] = inspection is not None
    result["mode"] = mode
    if label and mode == "trade_in" and result.get("ok"):
        count = db.execute(text("SELECT COUNT(*) FROM dealer_appraisals WHERE dealer_id = :user"), {"user": user.id}).scalar_one()
        if count >= MAX_SAVED_APPRAISALS:
            result["notes"].append("Appraisal not saved: you have reached the limit of saved appraisals. Delete old ones first.")
        else:
            row = db.execute(
                text("INSERT INTO dealer_appraisals (dealer_id, label, result) VALUES (:user, :label, CAST(:result AS JSONB)) RETURNING id"),
                {"user": user.id, "label": label, "result": json.dumps(result, default=str)},
            ).scalar_one()
            db.commit()
            result["saved_id"] = row
    return result


@router.get("/api/v1/dealer/appraisals")
def list_appraisals(user: User = Depends(require_dealer), db: Session = Depends(get_db)):
    rows = db.execute(
        text("SELECT id, label, result, created_at FROM dealer_appraisals WHERE dealer_id = :user ORDER BY created_at DESC, id DESC LIMIT 100"),
        {"user": user.id},
    ).mappings().all()
    return {"data": [dict(row) for row in rows]}


@router.delete("/api/v1/dealer/appraisals/{appraisal_id}", status_code=204)
def delete_appraisal(appraisal_id: int, request: Request, user: User = Depends(require_dealer), db: Session = Depends(get_db)):
    verify_write_origin(request)
    deleted = db.execute(
        text("DELETE FROM dealer_appraisals WHERE id = :id AND dealer_id = :user"), {"id": appraisal_id, "user": user.id}
    ).rowcount
    db.commit()
    if not deleted:
        raise HTTPException(404, "Appraisal not found")
