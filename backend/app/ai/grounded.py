"""Shared helpers for grounded, optional Claude text.

Every feature that writes free text with Claude goes through `claude_text`:
- Claude only when REVV_AI_PROVIDER=claude (ClaudeUnavailable otherwise);
- the shared daily spend cap is checked before the call and usage recorded after;
- server-side refusal fallback is enabled; refusals and truncation raise ValueError;
- the caller then runs a grounding check (`number_problems` / `banned_phrases`) and
  uses its own deterministic rules answer when anything fails.

Nothing here logs prompt or response content.
"""

import json
import re
from datetime import date

from sqlalchemy.orm import Session

from app.ai.client import claude_client
from app.ai.config import settings
from app.ai.usage import ensure_budget, record

FALLBACK_BETA = "server-side-fallback-2026-07-01"
NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")

# Claims REVV never lets a model make about a specific car or deal.
BANNED_CLAIMS = (
    "warranty", "finance approved", "accident-free", "accident free", "one owner",
    "full service history", "guaranteed", "mint condition", "no issues", "perfect condition",
    "@", "http", "www.",
)


def _variants(value) -> set[str]:
    """String forms a number may legitimately take in prose."""
    found: set[str] = set()
    if isinstance(value, bool):
        return found
    if isinstance(value, int):
        found.update({str(value), f"{value:,}"})
        if abs(value) >= 1000:
            thousands = value / 1000
            found.update({str(round(thousands)), f"{thousands:.1f}".rstrip("0").rstrip(".")})
    elif isinstance(value, float):
        for digits in (0, 1, 2):
            text = f"{value:,.{digits}f}"
            found.update({text, text.replace(",", "")})
        found.add(str(round(value)))
    elif isinstance(value, str):
        found.update(NUMBER.findall(value))
        try:
            parsed = date.fromisoformat(value)
        except ValueError:
            pass
        else:
            found.update({str(parsed.day), str(parsed.year), str(parsed.month), f"{parsed.month:02d}"})
    elif isinstance(value, dict):
        for item in value.values():
            found |= _variants(item)
    elif isinstance(value, (list, tuple)):
        for item in value:
            found |= _variants(item)
    return found


def allowed_numbers(*sources) -> set[str]:
    allowed: set[str] = set()
    for source in sources:
        allowed |= _variants(source)
    return allowed


def number_problems(text: str, *sources, extra: set[str] | None = None) -> list[str]:
    """Numbers in `text` that none of the sources (or `extra`) account for."""
    allowed = allowed_numbers(*sources) | (extra or set())
    problems = []
    for number in NUMBER.findall(text):
        cleaned = number.rstrip(".,")
        if cleaned not in allowed and cleaned.replace(",", "") not in allowed:
            problems.append(number)
    return problems


def banned_phrases(text: str, extra: tuple[str, ...] = ()) -> list[str]:
    lowered = text.lower()
    return [phrase for phrase in BANNED_CLAIMS + extra if phrase in lowered]


def facts_json(facts) -> str:
    return json.dumps(facts, ensure_ascii=False, sort_keys=True, default=str)


def claude_text(db: Session, *, system: str, user_text: str, feature: str, max_chars: int, effort: str = "low") -> str:
    """One grounded Claude call. Raises ClaudeUnavailable / BudgetExceeded / ValueError."""
    s = settings()
    client = claude_client()
    ensure_budget(db)
    response = client.beta.messages.create(
        model=s.model,
        max_tokens=4000,
        system=system,
        messages=[{"role": "user", "content": [{"type": "text", "text": user_text}]}],
        output_config={"effort": effort},
        betas=[FALLBACK_BETA],
        fallbacks="default",
    )
    record(db, response.usage, getattr(response, "_request_id", None), feature)
    if response.stop_reason == "refusal":
        raise ValueError("refused")
    if response.stop_reason == "max_tokens":
        raise ValueError("truncated")
    text = "\n\n".join(block.text for block in response.content if getattr(block, "type", None) == "text").strip()
    if not text or len(text) > max_chars:
        raise ValueError("empty or too long")
    return text
