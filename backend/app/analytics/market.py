"""Funnel, days-on-market and price-history figures for the seller dashboard.

Definitions (also in docs/AI_DEALER_FEATURES.md):
- Funnel stages, counted inside the selected window (today and the previous
  days-1 NZ calendar days):
    views      de-duplicated daily views (same rule as the views chart)
    watchers   watchlist additions still on a watchlist (a removed watch is gone)
    enquiries  buyer conversations started
    offers     negotiations opened
  Stage-to-stage rates are simple ratios of those counts, never per-person paths:
  REVV does not link a viewer to a later watcher, so this is a volume funnel.
- Days on market: whole days since listed_at for ACTIVE listings. "Market" is
  every other active, non-demo listing on REVV; listings whose date was
  backfilled by migration 010 are counted (they are at least that old) and the
  response says how many were estimated.

Counts only: nothing here identifies a viewer, watcher, enquirer or buyer.
"""

from datetime import date, datetime, timezone
from statistics import median
from zoneinfo import ZoneInfo

from sqlalchemy import bindparam, text
from sqlalchemy.orm import Session

DOM_BUCKETS = ((0, 7, "0–7"), (8, 14, "8–14"), (15, 30, "15–30"), (31, 60, "31–60"), (61, 90, "61–90"), (91, None, "90+"))
_NZ = ZoneInfo("Pacific/Auckland")
MIN_RELIABLE_MARKET = 5
NZ_START = "((:today - (:days - 1))::timestamp AT TIME ZONE 'Pacific/Auckland')"


def funnel(db: Session, ids: list[int], today: date, days: int) -> dict:
    """Window totals for each stage plus per-listing rows (for drill-down)."""
    stages = ("views", "watchers", "enquiries", "offers")
    per_listing: dict[int, dict] = {vid: dict.fromkeys(stages, 0) for vid in ids}
    if ids:
        params = {"ids": ids, "today": today, "days": days}
        queries = {
            "views": """
                WITH v AS (
                    SELECT vehicle_id, viewed_on FROM vehicle_view_events WHERE vehicle_id IN :ids
                    UNION ALL
                    SELECT vehicle_id, viewed_on FROM vehicle_anon_view_events WHERE vehicle_id IN :ids
                )
                SELECT vehicle_id, COUNT(*) AS n FROM v
                WHERE viewed_on > :today - :days GROUP BY vehicle_id
            """,
            "watchers": f"SELECT vehicle_id, COUNT(*) AS n FROM vehicle_watchlists WHERE vehicle_id IN :ids AND created_at >= {NZ_START} GROUP BY vehicle_id",
            "enquiries": f"SELECT vehicle_id, COUNT(*) AS n FROM conversations WHERE vehicle_id IN :ids AND created_at >= {NZ_START} GROUP BY vehicle_id",
            "offers": f"SELECT vehicle_id, COUNT(*) AS n FROM vehicle_offers WHERE vehicle_id IN :ids AND created_at >= {NZ_START} GROUP BY vehicle_id",
        }
        for stage, sql in queries.items():
            statement = text(sql).bindparams(bindparam("ids", expanding=True))
            for row in db.execute(statement, params):
                per_listing[row.vehicle_id][stage] = int(row.n)
    totals = {stage: sum(item[stage] for item in per_listing.values()) for stage in stages}
    steps = []
    for index, stage in enumerate(stages):
        previous = totals[stages[index - 1]] if index else None
        steps.append({
            "stage": stage,
            "count": totals[stage],
            "rate_from_previous_pct": (
                round(totals[stage] / previous * 100, 1) if previous else None
            ) if index else None,
        })
    return {
        "range_days": days,
        "stages": steps,
        "by_listing": [{"vehicle_id": vid, **counts} for vid, counts in per_listing.items()],
        "note": "Volume funnel: each stage is counted separately in this window, not by following individual buyers.",
    }


def _bucket(days: int) -> int:
    for index, (low, high, _) in enumerate(DOM_BUCKETS):
        if days >= low and (high is None or days <= high):
            return index
    return len(DOM_BUCKETS) - 1


def _is_demo(row) -> bool:
    blob = f"{row['model']} {row['variant'] or ''} {row['description'] or ''}".upper()
    return "DEMO" in blob and "NOT FOR SALE" in blob


def days_on_market(db: Session, owner_id: int) -> dict:
    """Histogram of days listed: the caller's active listings vs the rest of REVV."""
    rows = db.execute(text("""
        SELECT owner_id, listed_at, listed_at_estimated, model, variant, description
        FROM vehicles WHERE listing_status = 'active' AND listed_at IS NOT NULL
        ORDER BY id LIMIT 20000
    """)).mappings().all()
    now = datetime.now(timezone.utc)
    yours, market = [], []
    estimated = {"yours": 0, "market": 0}
    for row in rows:
        days = max(0, (now - row["listed_at"]).days)
        if row["owner_id"] == owner_id:
            yours.append(days)
            estimated["yours"] += bool(row["listed_at_estimated"])
        elif not _is_demo(row):
            market.append(days)
            estimated["market"] += bool(row["listed_at_estimated"])
    buckets = []
    for index, (low, high, label) in enumerate(DOM_BUCKETS):
        buckets.append({
            "label": label,
            "min_days": low,
            "max_days": high,
            "yours": sum(1 for d in yours if _bucket(d) == index),
            "market": sum(1 for d in market if _bucket(d) == index),
        })
    return {
        "buckets": buckets,
        "yours_count": len(yours),
        "market_count": len(market),
        "yours_median_days": median(yours) if yours else None,
        "market_median_days": median(market) if market else None,
        "estimated": estimated,
        # A median built mostly from backfilled start dates says little about real selling time.
        "market_median_reliable": len(market) - estimated["market"] >= MIN_RELIABLE_MARKET,
        "note": (
            "Market = other active, non-demo REVV listings. Listings live before 2 Dec 2026 have an "
            "estimated start date, so they are at least as old as shown."
        ),
    }


def price_history(db: Session, vehicle_id: int, since: date) -> list[dict]:
    rows = db.execute(text("""
        SELECT old_price_nzd, new_price_nzd, changed_at FROM vehicle_price_changes
        WHERE vehicle_id = :id AND changed_at >= (:since)::timestamp AT TIME ZONE 'Pacific/Auckland'
        ORDER BY changed_at, id LIMIT 100
    """), {"id": vehicle_id, "since": since}).mappings().all()
    return [
        {
            "date": row["changed_at"].astimezone(_NZ).date().isoformat(),
            "old_price_nzd": row["old_price_nzd"],
            "new_price_nzd": row["new_price_nzd"],
        }
        for row in rows
    ]

