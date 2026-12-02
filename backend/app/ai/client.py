"""One shared Anthropic client per process, created only when Claude is enabled."""

import logging
from functools import lru_cache

from app.ai.config import settings

log = logging.getLogger("revv.ai")


class ClaudeUnavailable(Exception):
    """Claude is switched off, the SDK isn't installed, or no credentials exist."""


@lru_cache(maxsize=1)
def _client():
    try:
        import anthropic
    except ImportError as error:  # requirements-ai.txt not installed
        raise ClaudeUnavailable("anthropic SDK not installed") from error
    s = settings()
    try:
        # Credentials come from ANTHROPIC_API_KEY (or an `ant auth login` profile);
        # they are never read, logged or returned by REVV itself.
        return anthropic.Anthropic(timeout=s.timeout_seconds, max_retries=1)
    except Exception as error:  # e.g. no credentials configured
        raise ClaudeUnavailable(type(error).__name__) from error


def claude_client():
    if not settings().claude_enabled:
        raise ClaudeUnavailable("REVV_AI_PROVIDER is not claude")
    return _client()
