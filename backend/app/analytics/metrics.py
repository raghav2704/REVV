"""Per-listing and portfolio metrics, views over time, and insights.

Definitions (also documented in docs/SELLER_ANALYTICS.md):
- views: de-duplicated daily views (signed-in + signed-out), owner excluded.
  "7 days" means today and the previous 6 NZ calendar days.
- watchers: how many people have the listing on their watchlist (never who).
- enquiries: buyer conversations started about the listing.
- offers: negotiations opened; best open offer is the highest current amount
  among offers still awaiting a response from either side.
- offer rate: offers ÷ all-time views, as a percentage (None with no views).
- days listed: whole days since the listing first went live (listed_at). Rows
  backfilled by migration 010 are flagged estimated: "at least N days".
- price changes: count of recorded price edits (recorded from migration 010).
"""

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import bindparam, text
from sqlalchemy.orm import Session

from app.analytics import market, pricing
from app.analytics.views import NZ_TODAY
from app.recommendations.engine import public_label

ALLOWED_RANGES = (7, 30, 90)
MAX_LISTINGS = 200
SLOW_MIN_DAYS = 21
SLOW_MAX_VIEWS_PER_WEEK = 5
FEW_PHOTOS = 4

KEY_SPECS = {
    "body_type": "body type",
    "fuel_type": "fuel type",
    "transmission": "transmission",
    "drivetrain": "drivetrain",
    "engine_cc": "engine size",
    "seats": "seats",
    "exterior_colour": "colour",
    "wof_expiry": "WOF expiry",
    "registration_expiry": "registration expiry",
}

OWNED_COLUMNS = (
    "id, make, model, variant, year, price_nzd, mileage_km, location, listing_status, "
    "listed_at, listed_at_estimated, body_type, fuel_type, transmission, drivetrain, engine_cc, "
    "seats, exterior_colour, condition, vehicle_origin, wof_expiry, registration_expiry, description"
)


def nz_today(db: Session) -> date:
    return db.execute(text(f"SELECT {NZ_TODAY}")).scalar_one()


def _grouped(db: Session, sql: str, ids: list[int], **params) -> dict[int, dict]:
    if not ids:
        return {}
    statement = text(sql).bindparams(bindparam("ids", expanding=True))
    return {row["vehicle_id"]: dict(row) for row in db.execute(statement, {"ids": ids, **params}).mappings()}


def _views(db: Session, ids: list[int], today: date) -> dict[int, dict]:
    return _grouped(db, """
        WITH v AS (
            SELECT vehicle_id, viewed_on FROM vehicle_view_events WHERE vehicle_id IN :ids
            UNION ALL
            SELECT vehicle_id, viewed_on FROM vehicle_anon_view_events WHERE vehicle_id IN :ids
        )
        SELECT vehicle_id,
               COUNT(*) AS total,
               COUNT(*) FILTER (WHERE viewed_on > :today - 7) AS d7,
               COUNT(*) FILTER (WHERE viewed_on > :today - 14
                                  AND viewed_on <= :today - 7) AS prev7,
               COUNT(*) FILTER (WHERE viewed_on > :today - 30) AS d30
        FROM v GROUP BY vehicle_id
    """, ids, today=today)


def views_series(db: Session, ids: list[int], today: date, days: int) -> list[dict]:
    counts = {}
    if ids:
        statement = text("""
            WITH v AS (
                SELECT vehicle_id, viewed_on FROM vehicle_view_events WHERE vehicle_id IN :ids
                UNION ALL
                SELECT vehicle_id, viewed_on FROM vehicle_anon_view_events WHERE vehicle_id IN :ids
            )
            SELECT viewed_on, COUNT(*) AS views FROM v
            WHERE viewed_on > :start GROUP BY viewed_on
        """).bindparams(bindparam("ids", expanding=True))
        counts = {row.viewed_on: row.views for row in db.execute(statement, {"ids": ids, "start": today - timedelta(days=days)})}
    return [
        {"date": (day := today - timedelta(days=offset)).isoformat(), "views": int(counts.get(day, 0))}
        for offset in range(days - 1, -1, -1)
    ]


SPARK_DAYS = 14


def daily_views_by_listing(db: Session, ids: list[int], today: date, days: int = SPARK_DAYS) -> dict[int, list[int]]:
    """Views per day for each listing over the last `days` days, oldest first (sparklines)."""
    result = {vid: [0] * days for vid in ids}
    if not ids:
        return result
    statement = text("""
        WITH v AS (
            SELECT vehicle_id, viewed_on FROM vehicle_view_events WHERE vehicle_id IN :ids
            UNION ALL
            SELECT vehicle_id, viewed_on FROM vehicle_anon_view_events WHERE vehicle_id IN :ids
        )
        SELECT vehicle_id, viewed_on, COUNT(*) AS n FROM v
        WHERE viewed_on > :today - :days GROUP BY vehicle_id, viewed_on
    """).bindparams(bindparam("ids", expanding=True))
    for row in db.execute(statement, {"ids": ids, "today": today, "days": days}):
        index = days - 1 - (today - row.viewed_on).days
        if 0 <= index < days:
            result[row.vehicle_id][index] = int(row.n)
    return result


def _counts(db: Session, ids: list[int]) -> dict[str, dict[int, dict]]:
    return {
        "watchers": _grouped(db, "SELECT vehicle_id, COUNT(*) AS n FROM vehicle_watchlists WHERE vehicle_id IN :ids GROUP BY vehicle_id", ids),
        "enquiries": _grouped(db, "SELECT vehicle_id, COUNT(*) AS n FROM conversations WHERE vehicle_id IN :ids GROUP BY vehicle_id", ids),
        "offers": _grouped(db, """
            SELECT vehicle_id,
                   COUNT(*) AS n,
                   COUNT(*) FILTER (WHERE status = 'pending_seller') AS awaiting_you,
                   COUNT(*) FILTER (WHERE status = 'accepted') AS accepted,
                   MAX(current_amount_nzd) FILTER (WHERE status IN ('pending_seller', 'pending_buyer')) AS best_open
            FROM vehicle_offers WHERE vehicle_id IN :ids GROUP BY vehicle_id
        """, ids),
        "prices": _grouped(db, """
            SELECT vehicle_id, COUNT(*) AS n, MAX(changed_at) AS last_changed,
                   (ARRAY_AGG(old_price_nzd ORDER BY changed_at, id))[1] AS first_price
            FROM vehicle_price_changes WHERE vehicle_id IN :ids GROUP BY vehicle_id
        """, ids),
        "photos": _grouped(db, "SELECT vehicle_id, COUNT(*) AS n FROM vehicle_images WHERE vehicle_id IN :ids GROUP BY vehicle_id", ids),
    }


def _days_listed(listed_at: datetime | None, now: datetime) -> int | None:
    if listed_at is None:
        return None
    return max(0, (now - listed_at).days)


def missing_specs(row: dict) -> list[str]:
    missing = []
    for field, label in KEY_SPECS.items():
        if field == "engine_cc" and (row.get("fuel_type") or "").lower() == "electric":
            continue
        if row.get(field) in (None, ""):
            missing.append(label)
    if len((row.get("description") or "").strip()) < 80:
        missing.append("description")
    return missing


def title(row: dict) -> str:
    return " ".join(str(part) for part in (row["year"], public_label(row["make"]), public_label(row["model"])) if part)


def listing_metrics(db: Session, rows: list[dict], today: date) -> list[dict]:
    ids = [row["id"] for row in rows]
    views = _views(db, ids, today)
    counts = _counts(db, ids)
    now = datetime.now(timezone.utc)
    result = []
    for row in rows:
        vid = row["id"]
        view = views.get(vid, {})
        offer = counts["offers"].get(vid, {})
        price = counts["prices"].get(vid, {})
        total_views = int(view.get("total", 0))
        offers = int(offer.get("n", 0))
        listing = pricing.to_listing(row)
        result.append({
            "vehicle_id": vid,
            "title": title(row),
            "variant": public_label(row["variant"]),
            "listing_status": row["listing_status"],
            "is_demo": listing.is_demo,
            "price_nzd": row["price_nzd"],
            "views_7d": int(view.get("d7", 0)),
            "views_prev_7d": int(view.get("prev7", 0)),
            "views_30d": int(view.get("d30", 0)),
            "views_total": total_views,
            "watchers": int(counts["watchers"].get(vid, {}).get("n", 0)),
            "enquiries": int(counts["enquiries"].get(vid, {}).get("n", 0)),
            "offers": offers,
            "offers_awaiting_you": int(offer.get("awaiting_you", 0)),
            "offers_accepted": int(offer.get("accepted", 0)),
            "best_open_offer_nzd": offer.get("best_open"),
            "offer_rate_pct": round(offers / total_views * 100, 1) if total_views else None,
            "days_listed": _days_listed(row["listed_at"], now) if row["listing_status"] == "active" else None,
            "days_listed_estimated": bool(row["listed_at_estimated"]),
            "price_changes": int(price.get("n", 0)),
            "last_price_change": price["last_changed"].isoformat() if price.get("last_changed") else None,
            "original_price_nzd": price.get("first_price"),
            "photos": int(counts["photos"].get(vid, {}).get("n", 0)),
            "missing_specs": missing_specs(row),
        })
    return result


def insights(metrics: list[dict], positions: dict[int, dict]) -> list[dict]:
    """Actionable, honest notes for active listings, most important first."""
    found = []
    for item in metrics:
        if item["listing_status"] != "active":
            continue
        vid, name = item["vehicle_id"], item["title"]
        if item["offers_awaiting_you"]:
            count = item["offers_awaiting_you"]
            found.append({"kind": "offer_waiting", "severity": "high", "vehicle_id": vid, "title": name,
                          "message": f"{count} offer{'s' if count != 1 else ''} waiting for your response.",
                          "action": "Respond in Deal Room"})
        if item["photos"] == 0:
            found.append({"kind": "missing_photos", "severity": "high", "vehicle_id": vid, "title": name,
                          "message": "No photos. Buyers can't see the car, and it shows a placeholder in search.",
                          "action": "Add photos"})
        elif item["photos"] < FEW_PHOTOS:
            found.append({"kind": "few_photos", "severity": "medium", "vehicle_id": vid, "title": name,
                          "message": f"Only {item['photos']} photo{'s' if item['photos'] != 1 else ''}. Add the interior, odometer and each side.",
                          "action": "Add photos"})
        days = item["days_listed"]
        if days is not None and days >= SLOW_MIN_DAYS:
            weekly = item["views_30d"] / min(days, 30) * 7
            if weekly < SLOW_MAX_VIEWS_PER_WEEK and item["offers"] == 0:
                prefix = "At least " if item["days_listed_estimated"] else ""
                found.append({"kind": "slow_moving", "severity": "medium", "vehicle_id": vid, "title": name,
                              "message": f"{prefix}{days} days listed, about {weekly:.1f} views a week and no offers yet.",
                              "action": "Review price and photos"})
        if item["missing_specs"]:
            specs = item["missing_specs"]
            shown = ", ".join(specs[:3]) + (f" and {len(specs) - 3} more" if len(specs) > 3 else "")
            found.append({"kind": "missing_specs", "severity": "medium" if len(item["missing_specs"]) > 2 else "low",
                          "vehicle_id": vid, "title": name,
                          "message": f"Missing {shown}. Buyers filter on these.", "action": "Complete the listing"})
        position = positions.get(vid)
        if position and position.get("available") and position["position"] != "within":
            above = position["position"] == "above"
            found.append({"kind": "price_position", "severity": "medium" if above else "low", "vehicle_id": vid, "title": name,
                          "message": (
                              f"Estimate: priced {abs(position['difference_pct']):.0f}% {'above' if above else 'below'} the middle of "
                              f"{pricing.money(position['low_nzd'])}–{pricing.money(position['high_nzd'])}, from "
                              f"{position['comparable_count']} comparable REVV listings."
                          ),
                          "comparable_count": position["comparable_count"],
                          "action": "See price guidance"})
    order = {"high": 0, "medium": 1, "low": 2}
    return sorted(found, key=lambda item: order[item["severity"]])


def owned_rows(db: Session, owner_id: int) -> list[dict]:
    return [dict(row) for row in db.execute(
        text(f"SELECT {OWNED_COLUMNS} FROM vehicles WHERE owner_id = :owner ORDER BY id DESC LIMIT {MAX_LISTINGS}"),
        {"owner": owner_id},
    ).mappings()]


def listing_row(db: Session, vehicle_id: int) -> dict | None:
    row = db.execute(text(f"SELECT {OWNED_COLUMNS}, owner_id FROM vehicles WHERE id = :id"), {"id": vehicle_id}).mappings().first()
    return dict(row) if row else None


def price_positions(db: Session, rows: list[dict]) -> dict[int, dict]:
    active = [row for row in rows if row["listing_status"] == "active"]
    if not active:
        return {}
    pool = pricing.active_pool(db)
    return {row["id"]: pricing.guidance(pricing.to_listing(row), pool) for row in active}


def _position_summary(position: dict | None) -> dict | None:
    if not position:
        return None
    if not position["available"]:
        return {"available": False, "comparable_count": position["comparable_count"]}
    return {key: position[key] for key in ("available", "position", "difference_pct", "low_nzd", "high_nzd", "comparable_count", "uses_demo_listings")}


def portfolio(db: Session, owner_id: int, days: int) -> dict:
    rows = owned_rows(db, owner_id)
    today = nz_today(db)
    metrics = listing_metrics(db, rows, today)
    positions = price_positions(db, rows)
    sparks = daily_views_by_listing(db, [row["id"] for row in rows], today)
    for item in metrics:
        item["price_position"] = _position_summary(positions.get(item["vehicle_id"]))
        item["views_daily_14d"] = sparks.get(item["vehicle_id"], [0] * SPARK_DAYS)
    active = [item for item in metrics if item["listing_status"] == "active"]
    known_days = [item["days_listed"] for item in active if item["days_listed"] is not None]
    total_views = sum(item["views_total"] for item in metrics)
    total_offers = sum(item["offers"] for item in metrics)
    open_offers = [item["best_open_offer_nzd"] for item in metrics if item["best_open_offer_nzd"]]
    return {
        "range_days": days,
        "today": today.isoformat(),
        "kpis": {
            "listings": len(metrics),
            "active_listings": len(active),
            "views_7d": sum(item["views_7d"] for item in metrics),
            "views_prev_7d": sum(item["views_prev_7d"] for item in metrics),
            "views_30d": sum(item["views_30d"] for item in metrics),
            "views_total": total_views,
            "watchers": sum(item["watchers"] for item in metrics),
            "enquiries": sum(item["enquiries"] for item in metrics),
            "offers": total_offers,
            "offers_awaiting_you": sum(item["offers_awaiting_you"] for item in metrics),
            "best_open_offer_nzd": max(open_offers) if open_offers else None,
            "offer_rate_pct": round(total_offers / total_views * 100, 1) if total_views else None,
            "avg_days_listed": round(sum(known_days) / len(known_days)) if known_days else None,
            "days_listed_estimated": any(item["days_listed_estimated"] for item in active),
        },
        "series": views_series(db, [row["id"] for row in rows], today, days),
        "listings": metrics,
        "insights": insights(metrics, positions),
        "funnel": market.funnel(db, [row["id"] for row in rows], today, days),
        "days_on_market": market.days_on_market(db, owner_id),
    }


def single_listing(db: Session, row: dict, days: int) -> dict:
    today = nz_today(db)
    [metrics] = listing_metrics(db, [row], today)
    position = price_positions(db, [row]).get(row["id"])
    metrics["price_position"] = _position_summary(position)
    return {
        "range_days": days,
        "today": today.isoformat(),
        "listing": metrics,
        "series": views_series(db, [row["id"]], today, days),
        "insights": insights([metrics], {row["id"]: position} if position else {}),
        "funnel": market.funnel(db, [row["id"]], today, days),
        "price_history": market.price_history(db, row["id"], today - timedelta(days=days - 1)),
    }
