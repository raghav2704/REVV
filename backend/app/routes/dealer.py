"""REVV Dealer Premium: AI listing analysis.

Access is controlled by `premium_entitlements`. During the invite-only beta an
admin grants plan 'beta' (free). Plan 'premium' is reserved for future paid
subscriptions; no payment is taken anywhere in this module.

Security model:
- every endpoint requires a signed-in user;
- analysis requires an active entitlement (403 otherwise) and listing
  ownership (404 otherwise, so other sellers' listing IDs are not confirmed);
- unsafe requests are origin-checked (CSRF) by the shared middleware and here;
- per-user burst rate limit plus a rolling 24-hour AI usage quota bound cost;
- only REVV-computed facts and the seller's own description go to the model.
"""

import hashlib
import json
import os
import re
from datetime import date, datetime, timezone
from statistics import median

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.dealer import ai_analyst
from app.models import Vehicle
from app.models.user import User
from app.recommendations.engine import public_label
from app.routes.auth import get_current_user
from app.security import auth_rate_limit, verify_write_origin

router = APIRouter(prefix="/api/v1/dealer", tags=["Dealer Premium"])

VehicleId = Path(ge=1, le=2_147_483_647)
CACHE_HOURS = 24
SPEC_FIELDS = {
    "body_type": "Body type",
    "fuel_type": "Fuel type",
    "transmission": "Transmission",
    "drivetrain": "Drivetrain",
    "seats": "Seats",
    "engine_cc": "Engine size",
    "condition": "Condition",
    "exterior_colour": "Colour",
    "wof_expiry": "WOF expiry",
    "registration_expiry": "Registration expiry",
}


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def daily_limit() -> int:
    try:
        return max(0, min(500, int(os.getenv("REVV_DEALER_AI_DAILY_LIMIT", "20"))))
    except ValueError:
        return 20


def beta_open() -> bool:
    return os.getenv("REVV_PREMIUM_BETA_OPEN", "false").strip().lower() == "true"


def active_plan(db: Session, user: User) -> str | None:
    row = db.execute(
        text("SELECT plan FROM premium_entitlements WHERE user_id = :id AND status = 'active'"),
        {"id": user.id},
    ).scalar_one_or_none()
    if row:
        return row
    return "beta" if beta_open() else None


def usage_today(db: Session, user: User) -> int:
    return int(
        db.execute(
            text(
                "SELECT COUNT(*) FROM dealer_ai_analyses "
                "WHERE user_id = :id AND ai_generated AND created_at > NOW() - INTERVAL '24 hours'"
            ),
            {"id": user.id},
        ).scalar_one()
    )


def usage(db: Session, user: User) -> dict:
    used, limit = usage_today(db, user), daily_limit()
    return {"used": used, "limit": limit, "remaining": max(0, limit - used)}


def require_plan(db: Session, user: User) -> str:
    plan = active_plan(db, user)
    if plan is None:
        raise HTTPException(
            403,
            "AI listing analysis is a premium feature. During the beta it is free for invited dealers.",
        )
    return plan


def owned_vehicle(db: Session, user: User, vehicle_id: int) -> Vehicle:
    vehicle = db.get(Vehicle, vehicle_id)
    if vehicle is None or vehicle.owner_id != user.id or vehicle.listing_status == "deleted":
        raise HTTPException(404, "Listing not found")
    return vehicle


def model_key_sql(value: str) -> str:
    return re.sub(r"[\s-]", "", public_label(value) or "").casefold()


def percentile_rank(values: list[int], value: int) -> int:
    return round(100 * sum(1 for v in values if v < value) / len(values))


def quantile(values: list[int], q: float) -> int:
    ordered = sorted(values)
    position = (len(ordered) - 1) * q
    low = int(position)
    high = min(low + 1, len(ordered) - 1)
    return round(ordered[low] + (ordered[high] - ordered[low]) * (position - low))


def market_facts(db: Session, vehicle: Vehicle) -> dict:
    rows = db.execute(
        text(
            """
            SELECT price_nzd, mileage_km, model
            FROM vehicles
            WHERE listing_status = 'active'
              AND id <> :id
              AND lower(make) = lower(:make)
              AND year BETWEEN :year - 2 AND :year + 2
              AND price_nzd > 0
            LIMIT 2000
            """
        ),
        {"id": vehicle.id, "make": vehicle.make, "year": vehicle.year},
    ).all()
    key = model_key_sql(vehicle.model)
    comps = [row for row in rows if model_key_sql(row.model) == key]
    facts = {
        "comparison": f"Active REVV listings of the same make and model within 2 years of {vehicle.year}",
        "comparable_count": len(comps),
    }
    if len(comps) < 3:
        facts["position"] = "not_enough_data"
        return facts
    prices = [row.price_nzd for row in comps]
    kms = [row.mileage_km for row in comps if row.mileage_km is not None]
    p25, p75 = quantile(prices, 0.25), quantile(prices, 0.75)
    facts.update(
        median_price_nzd=round(median(prices)),
        typical_price_range_nzd=[p25, p75],
        your_price_percentile=percentile_rank(prices, vehicle.price_nzd),
        position=(
            "below_typical" if vehicle.price_nzd < p25
            else "above_typical" if vehicle.price_nzd > p75
            else "within_typical"
        ),
    )
    if kms and vehicle.mileage_km is not None:
        facts["median_mileage_km"] = round(median(kms))
        facts["your_mileage_percentile"] = percentile_rank(kms, vehicle.mileage_km)
    return facts


def quality_facts(db: Session, vehicle: Vehicle) -> dict:
    photos = int(
        db.execute(
            text("SELECT COUNT(*) FROM vehicle_images WHERE vehicle_id = :id"), {"id": vehicle.id}
        ).scalar_one()
    )
    description = (vehicle.description or "").strip()
    missing = [label for field, label in SPEC_FIELDS.items() if getattr(vehicle, field, None) in (None, "")]
    today = date.today()
    checks = [
        {"label": "At least 6 photos", "ok": photos >= 6, "tip": f"You have {photos}. Listings with more photos get more attention."},
        {"label": "Description of 200+ characters", "ok": len(description) >= 200, "tip": f"Your description has {len(description)} characters."},
        {"label": "All key details filled in", "ok": not missing, "tip": ("Missing: " + ", ".join(missing)) if missing else "All key details are filled in."},
        {
            "label": "WOF current",
            "ok": bool(vehicle.wof_expiry and vehicle.wof_expiry >= today),
            "tip": "A current WOF reassures buyers." if not vehicle.wof_expiry else f"WOF expires {vehicle.wof_expiry.isoformat()}.",
        },
    ]
    return {
        "score": round(100 * sum(c["ok"] for c in checks) / len(checks)),
        "photo_count": photos,
        "description_characters": len(description),
        "missing_details": missing,
        "checks": checks,
    }


def engagement_facts(db: Session, vehicle: Vehicle) -> dict:
    row = db.execute(
        text(
            """
            SELECT
                (SELECT COUNT(*) FROM vehicle_view_events WHERE vehicle_id = :id) AS views,
                (SELECT COUNT(*) FROM vehicle_view_events
                  WHERE vehicle_id = :id AND viewed_on >= CURRENT_DATE - 7) AS views_last_7_days,
                (SELECT COUNT(*) FROM vehicle_watchlists WHERE vehicle_id = :id) AS watchers,
                (SELECT COUNT(*) FROM vehicle_offers WHERE vehicle_id = :id) AS offers,
                (SELECT COUNT(*) FROM vehicle_offers
                  WHERE vehicle_id = :id AND status = 'pending_seller') AS offers_awaiting_you,
                (SELECT MAX(current_amount_nzd) FROM vehicle_offers
                  WHERE vehicle_id = :id AND status IN ('pending_seller', 'pending_buyer')) AS highest_open_offer_nzd
            """
        ),
        {"id": vehicle.id},
    ).mappings().one()
    facts = {key: (int(value) if value is not None else None) for key, value in row.items()}
    facts["watch_rate_percent"] = round(100 * facts["watchers"] / facts["views"]) if facts["views"] else None
    return facts


def listing_facts(vehicle: Vehicle) -> dict:
    """Public listing fields only: no VIN, plate, owner or buyer identities."""
    facts = {
        "make": vehicle.make,
        "model": public_label(vehicle.model),
        "variant": public_label(getattr(vehicle, "variant", None)),
        "year": vehicle.year,
        "price_nzd": vehicle.price_nzd,
        "mileage_km": vehicle.mileage_km,
        "location": vehicle.location,
        "listing_status": vehicle.listing_status,
    }
    for field in ("body_type", "fuel_type", "transmission", "drivetrain", "seats", "engine_cc", "condition", "exterior_colour", "vehicle_origin"):
        facts[field] = getattr(vehicle, field, None)
    return facts


class BetaAccessUpdate(BaseModel):
    email: EmailStr
    enabled: bool
    note: str = Field(default="", max_length=200)


# -----------------------------------------
# DEALER ENDPOINTS
# -----------------------------------------


@router.get("/premium/status")
def premium_status(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    plan = active_plan(db, user)
    return {
        "premium_active": plan is not None,
        "plan": plan,
        "beta": True,
        "payments_enabled": False,
        "usage": usage(db, user) if plan else None,
    }


@router.get("/listings/{vehicle_id}/ai-analysis")
def latest_analysis(
    vehicle_id: int = VehicleId,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    require_plan(db, user)
    owned_vehicle(db, user, vehicle_id)
    row = db.execute(
        text(
            "SELECT result FROM dealer_ai_analyses WHERE vehicle_id = :v AND user_id = :u "
            "ORDER BY created_at DESC, id DESC LIMIT 1"
        ),
        {"v": vehicle_id, "u": user.id},
    ).scalar_one_or_none()
    if row is None:
        raise HTTPException(404, "No analysis yet")
    return {**row, "cached": True, "usage": usage(db, user)}


@router.post("/listings/{vehicle_id}/ai-analysis")
def analyse_listing(
    request: Request,
    vehicle_id: int = VehicleId,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)
    plan = require_plan(db, user)
    auth_rate_limit(request, "dealer_ai_analysis", 10, 60, identity=f"user:{user.id}")
    vehicle = owned_vehicle(db, user, vehicle_id)

    description = (vehicle.description or "").strip()[:3000]
    facts = {
        "listing": listing_facts(vehicle),
        "market": market_facts(db, vehicle),
        "quality": quality_facts(db, vehicle),
        "engagement": engagement_facts(db, vehicle),
    }
    model = ai_analyst.model_name()
    fingerprint = hashlib.sha256(
        json.dumps([ai_analyst.PROMPT_VERSION, model, facts, description], sort_keys=True, default=str).encode()
    ).hexdigest()

    cached = db.execute(
        text(
            """
            SELECT result FROM dealer_ai_analyses
            WHERE vehicle_id = :v AND user_id = :u AND fingerprint = :f AND ai_generated
              AND created_at > NOW() - make_interval(hours => :h)
            ORDER BY created_at DESC LIMIT 1
            """
        ),
        {"v": vehicle.id, "u": user.id, "f": fingerprint, "h": CACHE_HOURS},
    ).scalar_one_or_none()
    if cached is not None:
        return {**cached, "cached": True, "usage": usage(db, user)}

    result = {
        "vehicle_id": vehicle.id,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "plan": plan,
        "market": facts["market"],
        "quality": facts["quality"],
        "engagement": facts["engagement"],
        "ai": None,
        "ai_status": "unavailable",
        "notes": [],
    }

    if usage_today(db, user) >= daily_limit():
        result["ai_status"] = "limit_reached"
        result["notes"].append(
            "You have used today's AI analyses. The figures below are still up to date; AI advice is available again within 24 hours."
        )
        return {**result, "cached": False, "usage": usage(db, user)}

    advice, reason = ai_analyst.generate_advice(facts, description)
    if advice is None:
        result["notes"].append(f"AI advice is unavailable right now ({reason}). The figures below are still accurate.")
        return {**result, "cached": False, "usage": usage(db, user)}

    result.update(ai=advice, ai_status="ok", model=model)
    result["notes"].append("AI advice is based only on the figures shown here. Check it before acting on it.")
    db.execute(
        text(
            "INSERT INTO dealer_ai_analyses (vehicle_id, user_id, fingerprint, ai_generated, model, result) "
            "VALUES (:v, :u, :f, TRUE, :m, CAST(:r AS JSONB))"
        ),
        {"v": vehicle.id, "u": user.id, "f": fingerprint, "m": model[:60], "r": json.dumps(result, default=str)},
    )
    db.commit()
    return {**result, "cached": False, "usage": usage(db, user)}


# -----------------------------------------
# ADMIN: BETA ACCESS
# -----------------------------------------


def require_admin(user: User):
    if user.role != "admin":
        raise HTTPException(403, "Admin access required")


@router.get("/admin/beta-access")
def list_beta_access(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    require_admin(user)
    rows = db.execute(
        text(
            """
            SELECT u.id AS user_id, u.full_name, u.email, p.plan, p.status, p.granted_at, p.revoked_at, p.note
            FROM premium_entitlements p JOIN users u ON u.id = p.user_id
            ORDER BY p.granted_at DESC
            LIMIT 500
            """
        )
    ).mappings().all()
    return {"open_beta": beta_open(), "users": [dict(row) for row in rows]}


@router.put("/admin/beta-access")
def set_beta_access(
    payload: BetaAccessUpdate,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    verify_write_origin(request)
    require_admin(user)
    auth_rate_limit(request, "admin_beta_access", 60, 60, identity=f"user:{user.id}")
    target = db.execute(
        text("SELECT id FROM users WHERE lower(email) = lower(:email)"), {"email": payload.email}
    ).scalar_one_or_none()
    if target is None:
        raise HTTPException(404, "No account with that email. Ask the dealer to register first.")
    existing = db.execute(
        text("SELECT plan FROM premium_entitlements WHERE user_id = :id"), {"id": target}
    ).scalar_one_or_none()
    if existing == "premium":
        # Paid plans are managed by billing, not by beta invitations.
        raise HTTPException(409, "This account has a paid plan; beta access cannot change it.")
    if payload.enabled:
        db.execute(
            text(
                """
                INSERT INTO premium_entitlements (user_id, plan, status, granted_by, note)
                VALUES (:id, 'beta', 'active', :admin, :note)
                ON CONFLICT (user_id) DO UPDATE
                SET status = 'active', granted_by = :admin, granted_at = NOW(), revoked_at = NULL, note = :note
                """
            ),
            {"id": target, "admin": user.id, "note": payload.note.strip()},
        )
    else:
        db.execute(
            text(
                "UPDATE premium_entitlements SET status = 'revoked', revoked_at = NOW() "
                "WHERE user_id = :id AND plan = 'beta'"
            ),
            {"id": target},
        )
    db.commit()
    return {"user_id": target, "plan": "beta", "status": "active" if payload.enabled else "revoked"}
