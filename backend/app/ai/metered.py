"""Preference interpreters that respect the shared daily AI spend cap.

The finder's Claude interpreter predates the shared AI layer: on its own it
neither checks the daily cap nor records usage. `metered_interpreter(db)` returns
the free rules interpreter when Claude is off or today's cap is reached, and
otherwise a Claude interpreter whose usage is recorded in ai_usage_daily.
"""

import logging

from sqlalchemy.orm import Session

from app.ai.config import settings
from app.ai.usage import BudgetExceeded, ensure_budget, record
from app.recommendations.interpreter import (
    ClaudePreferenceInterpreter,
    PreferenceInterpreter,
    RuleBasedPreferenceInterpreter,
)

log = logging.getLogger("revv.ai")
CAP_NOTE = "REVV's AI has reached today's limit, so the free rule-based reader was used."


def metered_interpreter(db: Session, feature: str = "finder_interpreter") -> tuple[PreferenceInterpreter, str | None]:
    """(interpreter, note). The note is set when the cap forced the rules reader."""
    if not settings().claude_enabled:
        return RuleBasedPreferenceInterpreter(), None
    try:
        ensure_budget(db)
    except BudgetExceeded:
        return RuleBasedPreferenceInterpreter(), CAP_NOTE

    def hook(usage) -> None:
        try:
            record(db, usage, None, feature)
        except Exception as error:  # accounting must never break search
            db.rollback()
            log.warning("finder_interpreter usage_record_failed type=%s", type(error).__name__)

    return ClaudePreferenceInterpreter(usage_hook=hook), None
