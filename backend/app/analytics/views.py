"""Server-side listing view recording.

A view counts at most once per viewer, per listing, per New Zealand calendar day.

- Signed-in viewers are keyed by their user id (vehicle_view_events, migration 006).
- Signed-out viewers are keyed by SHA-256(daily salt, listing, client address,
  user agent) (vehicle_anon_view_events, migration 010). The salt is random,
  stored only in analytics_daily_salts and deleted after two days, so a key cannot
  be recomputed from an address later or linked across days. No IP address or
  user agent is stored.
- The listing owner's own views are never counted.
- Obvious automated traffic is skipped: no user agent, crawler/bot/headless/
  HTTP-library user agents, and browser prefetches.

Limitations: anonymous de-duplication is best-effort (a visitor who changes
network or browser counts again, and visitors sharing an address and browser
build count once). Behind a proxy, request.client.host must be the real client
address (see docs/SECURITY-OPERATIONS.txt on forwarded headers).
"""

import hashlib
import re
import secrets

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models import Vehicle
from app.models.user import User

NZ_TODAY = "(NOW() AT TIME ZONE 'Pacific/Auckland')::date"

_BOT_PATTERN = re.compile(
    r"bot|crawl|spider|slurp|scrap|fetch|preview|headless|phantom|puppeteer|playwright|"
    r"selenium|lighthouse|pagespeed|monitor|uptime|curl|wget|python|httpx|aiohttp|okhttp|"
    r"java/|go-http|node-fetch|axios|postman|insomnia|libwww|facebookexternalhit|embedly|"
    r"whatsapp|telegram|discord|skype|bingpreview",
    re.IGNORECASE,
)


def is_probably_automated(request: Request) -> bool:
    agent = request.headers.get("user-agent", "").strip()
    if len(agent) < 12 or _BOT_PATTERN.search(agent):
        return True
    purpose = (request.headers.get("sec-purpose") or request.headers.get("purpose") or "").lower()
    return "prefetch" in purpose or "prerender" in purpose


def _daily_salt(db: Session) -> tuple[bytes, object]:
    day = db.execute(text(f"SELECT {NZ_TODAY}")).scalar_one()
    db.execute(
        text("INSERT INTO analytics_daily_salts(day, salt) VALUES (:day, :salt) ON CONFLICT (day) DO NOTHING"),
        {"day": day, "salt": secrets.token_bytes(32)},
    )
    # Old salts are deleted so earlier visitor keys can never be recomputed.
    db.execute(text("DELETE FROM analytics_daily_salts WHERE day < :day - 1"), {"day": day})
    salt = db.execute(text("SELECT salt FROM analytics_daily_salts WHERE day = :day"), {"day": day}).scalar_one()
    return bytes(salt), day


def visitor_hash(salt: bytes, vehicle_id: int, address: str, agent: str) -> str:
    material = f"{vehicle_id}\x1f{address}\x1f{agent}".encode()
    return hashlib.sha256(salt + material).hexdigest()


def record_view(db: Session, vehicle: Vehicle, user: User | None, request: Request) -> dict:
    """Record one view if it should count. Commits. Returns {"counted": bool}."""
    if user is not None and vehicle.owner_id == user.id:
        return {"counted": False, "reason": "owner"}
    if is_probably_automated(request):
        return {"counted": False, "reason": "automated"}

    if user is not None:
        result = db.execute(
            text(f"""
                INSERT INTO vehicle_view_events (vehicle_id, viewer_id, viewed_on)
                VALUES (:vehicle_id, :viewer_id, {NZ_TODAY})
                ON CONFLICT DO NOTHING
            """),
            {"vehicle_id": vehicle.id, "viewer_id": user.id},
        )
    else:
        salt, day = _daily_salt(db)
        address = request.client.host if request.client else "unknown"
        key = visitor_hash(salt, vehicle.id, address, request.headers.get("user-agent", ""))
        result = db.execute(
            text("""
                INSERT INTO vehicle_anon_view_events (vehicle_id, visitor_hash, viewed_on)
                VALUES (:vehicle_id, :key, :day)
                ON CONFLICT DO NOTHING
            """),
            {"vehicle_id": vehicle.id, "key": key, "day": day},
        )
    db.commit()
    return {"counted": result.rowcount > 0}
