"""Daily AI spend cap and token accounting, shared by every worker via PostgreSQL."""

import logging
from datetime import datetime, timezone

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.ai.config import settings

log = logging.getLogger("revv.ai")


class BudgetExceeded(Exception):
    """Today's AI spend cap is reached; callers fall back to the rules engine."""


def today():
    return datetime.now(timezone.utc).date()


def spent_today(db: Session) -> float:
    value = db.execute(
        text("SELECT cost_usd FROM ai_usage_daily WHERE day = :day"), {"day": today()}
    ).scalar()
    return float(value or 0)


def ensure_budget(db: Session) -> None:
    budget = settings().daily_budget_usd
    if budget <= 0 or spent_today(db) >= budget:
        raise BudgetExceeded()


def cost_of(usage) -> float:
    s = settings()
    read = getattr(usage, "cache_read_input_tokens", 0) or 0
    write = getattr(usage, "cache_creation_input_tokens", 0) or 0
    return (
        (usage.input_tokens or 0) * s.input_per_mtok
        + (usage.output_tokens or 0) * s.output_per_mtok
        + read * s.cache_read_per_mtok
        + write * s.cache_write_per_mtok
    ) / 1_000_000


def record(db: Session, usage, request_id: str | None, feature: str) -> None:
    """Add one model call to today's totals. Logs counts only, never content."""
    read = getattr(usage, "cache_read_input_tokens", 0) or 0
    write = getattr(usage, "cache_creation_input_tokens", 0) or 0
    cost = cost_of(usage)
    db.execute(
        text(
            """
            INSERT INTO ai_usage_daily AS u
                (day, requests, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd)
            VALUES (:day, 1, :input, :output, :read, :write, :cost)
            ON CONFLICT (day) DO UPDATE SET
                requests = u.requests + 1,
                input_tokens = u.input_tokens + EXCLUDED.input_tokens,
                output_tokens = u.output_tokens + EXCLUDED.output_tokens,
                cache_read_tokens = u.cache_read_tokens + EXCLUDED.cache_read_tokens,
                cache_write_tokens = u.cache_write_tokens + EXCLUDED.cache_write_tokens,
                cost_usd = u.cost_usd + EXCLUDED.cost_usd
            """
        ),
        {
            "day": today(),
            "input": usage.input_tokens or 0,
            "output": usage.output_tokens or 0,
            "read": read,
            "write": write,
            "cost": round(cost, 4),
        },
    )
    db.commit()
    log.info(
        "ai_call feature=%s request_id=%s input=%s output=%s cache_read=%s cache_write=%s cost_usd=%.4f",
        feature, request_id, usage.input_tokens, usage.output_tokens, read, write, cost,
    )
