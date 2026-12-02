"""AI settings, read from the environment once per process.

REVV_AI_PROVIDER         "claude" turns Claude on; anything else keeps the free rules engine.
ANTHROPIC_API_KEY        Read by the Anthropic SDK itself (or an `ant auth login` profile).
REVV_AI_MODEL            Default claude-opus-5-5.
REVV_AI_EFFORT           low | medium | high (default medium).
REVV_AI_TIMEOUT_SECONDS  Per model call (default 30). The advisor makes at most
                         REVV_AI_MAX_ROUNDS calls per user message.
REVV_AI_DAILY_BUDGET_USD Hard daily spend cap across all workers (default 5).
                         When reached, the advisor answers with the rules engine.
"""

import os
from dataclasses import dataclass
from functools import lru_cache


@dataclass(frozen=True)
class AISettings:
    provider: str
    model: str
    effort: str
    timeout_seconds: float
    max_rounds: int
    daily_budget_usd: float
    # Per-million-token prices used for the spend cap (Claude Opus 5.5 rates).
    input_per_mtok: float
    output_per_mtok: float
    cache_read_per_mtok: float
    cache_write_per_mtok: float

    @property
    def claude_enabled(self) -> bool:
        return self.provider == "claude"


def _float(name: str, default: float, low: float, high: float) -> float:
    try:
        value = float(os.getenv(name, default))
    except ValueError:
        return default
    return min(high, max(low, value))


@lru_cache(maxsize=1)
def settings() -> AISettings:
    effort = os.getenv("REVV_AI_EFFORT", "medium").strip().lower()
    return AISettings(
        provider=os.getenv("REVV_AI_PROVIDER", "rules").strip().lower(),
        model=os.getenv("REVV_AI_MODEL", "claude-opus-5-5").strip(),
        effort=effort if effort in {"low", "medium", "high"} else "medium",
        timeout_seconds=_float("REVV_AI_TIMEOUT_SECONDS", 30, 5, 120),
        max_rounds=int(_float("REVV_AI_MAX_ROUNDS", 5, 2, 8)),
        daily_budget_usd=_float("REVV_AI_DAILY_BUDGET_USD", 5, 0, 10_000),
        input_per_mtok=4.0,
        output_per_mtok=20.0,
        cache_read_per_mtok=0.20,
        cache_write_per_mtok=5.0,
    )
