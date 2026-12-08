"""AI settings, read from the environment once per process.

REVV_AI_PROVIDER         "claude" turns Claude on; anything else keeps the free rules engine.
ANTHROPIC_API_KEY        Read by the Anthropic SDK itself (or an `ant auth login` profile).
REVV_AI_MODEL            Default claude-haiku-5-5 (cheapest). The spend cap uses that model's prices.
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
    # Per-million-token prices of `model`, used for the spend cap (see PRICES).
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


DEFAULT_MODEL = "claude-haiku-5-5"
# USD per million tokens: (input, output, cache read, 5-minute cache write).
# Haiku 5.5 is priced for prompts up to 100K tokens, which every REVV call stays under.
PRICES = {
    "claude-haiku-5-5": (0.10, 0.50, 0.01, 0.125),
    "claude-sonnet-5-5": (2.0, 10.0, 0.10, 2.50),
    "claude-opus-5-5": (4.0, 20.0, 0.20, 5.0),
    "claude-fable-5-2": (8.0, 40.0, 0.20, 10.0),
}
# An unknown model is costed at the highest rate so the cap can only err on the safe side.
UNKNOWN_MODEL_PRICES = (10.0, 50.0, 1.0, 12.5)


def model_name() -> str:
    return os.getenv("REVV_AI_MODEL", DEFAULT_MODEL).strip() or DEFAULT_MODEL


@lru_cache(maxsize=1)
def settings() -> AISettings:
    effort = os.getenv("REVV_AI_EFFORT", "medium").strip().lower()
    model = model_name()
    input_price, output_price, cache_read, cache_write = PRICES.get(model, UNKNOWN_MODEL_PRICES)
    return AISettings(
        provider=os.getenv("REVV_AI_PROVIDER", "rules").strip().lower(),
        model=model,
        effort=effort if effort in {"low", "medium", "high"} else "medium",
        timeout_seconds=_float("REVV_AI_TIMEOUT_SECONDS", 30, 5, 120),
        max_rounds=int(_float("REVV_AI_MAX_ROUNDS", 5, 2, 8)),
        daily_budget_usd=_float("REVV_AI_DAILY_BUDGET_USD", 5, 0, 10_000),
        input_per_mtok=input_price,
        output_per_mtok=output_price,
        cache_read_per_mtok=cache_read,
        cache_write_per_mtok=cache_write,
    )
