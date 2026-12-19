"""Redis-backed distributed RPM rate limiter, exponential backoff, and token budget guard."""

import asyncio
from collections import deque
from collections.abc import Awaitable, Callable
import json
import logging
import math
import random
import time
from typing import Any, TypeVar

import redis.asyncio as aioredis

from app.core.config import settings

logger = logging.getLogger("tabi.llm_guard")

T = TypeVar("T")

_redis_client: aioredis.Redis | None = None
_local_lock = asyncio.Lock()
_local_timestamps: deque[float] = deque()

REDIS_RPM_KEY = "tabi:llm:rpm"

# Atomic sliding-window rate limiter script: prevents concurrent race conditions
_LUA_RPM_SCRIPT = """
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_start = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', window_start)
local count = redis.call('ZCARD', key)
if count >= limit then
  return 0
end
redis.call('ZADD', key, now, member)
redis.call('EXPIRE', key, 70)
return 1
"""


def estimate_tokens(text: str) -> int:
    """Approximate token count (~4 chars per token)."""
    if not text:
        return 0
    return math.ceil(len(text) / 4)


def compact_stay_for_prompt(stay: dict[str, Any]) -> dict[str, Any]:
    """Strip heavy/unused fields so stay context stays within token budget."""
    return {
        "slug": stay.get("slug"),
        "title": stay.get("title"),
        "location": stay.get("location"),
        "category": stay.get("category"),
        "badge": stay.get("badge"),
        "price_per_night": stay.get("price_per_night"),
        "rating": stay.get("rating"),
        "max_guests": stay.get("max_guests"),
        "summary": stay.get("summary"),
        "amenities": (stay.get("amenities") or [])[:6],
        "highlights": (stay.get("highlights") or [])[:3],
        "suggested_activities": (stay.get("suggested_activities") or [])[:3],
        "vibe_tags": (stay.get("vibe_tags") or [])[:5],
    }


def trim_conversation_context(
    messages: list[dict[str, Any]],
    stays: list[dict[str, Any]] | None = None,
    system_chars: int = 500,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Enforce LLM_MAX_HISTORY_TURNS (max 8 messages) and LLM_MAX_INPUT_TOKEN_BUDGET."""
    max_messages = max(2, settings.llm_max_history_turns * 2)
    trimmed_msgs = [
        {"role": m.get("role", "user"), "content": str(m.get("content", ""))[:600]}
        for m in messages[-max_messages:]
    ]

    compacted_stays = [compact_stay_for_prompt(s) for s in (stays or [])]

    def _total_tokens() -> int:
        msg_chars = sum(len(m["content"]) + 16 for m in trimmed_msgs)
        stay_chars = len(json.dumps(compacted_stays)) if compacted_stays else 0
        return math.ceil((system_chars + msg_chars + stay_chars) / 4)

    while len(trimmed_msgs) > 2 and _total_tokens() > settings.llm_max_input_token_budget:
        trimmed_msgs.pop(0)

    while len(compacted_stays) > 3 and _total_tokens() > settings.llm_max_input_token_budget:
        compacted_stays.pop()

    return trimmed_msgs, compacted_stays


async def _get_redis() -> aioredis.Redis | None:
    global _redis_client
    url = (settings.redis_url or "").strip()
    if not url:
        return None
    if _redis_client is None:
        _redis_client = aioredis.from_url(url, decode_responses=True, socket_timeout=1.5)
    return _redis_client


async def close_llm_guard() -> None:
    global _redis_client
    client = _redis_client
    _redis_client = None
    if client is not None:
        try:
            await client.aclose()
        except RuntimeError:
            # Event loop may already be closed during test/worker teardown
            pass


async def acquire_llm_slot() -> bool:
    """Atomic sliding-window RPM limiter backed by Redis with local async lock fallback."""
    rpm_limit = max(1, settings.llm_max_requests_per_minute)
    now = time.time()
    window_start = now - 60.0

    client = await _get_redis()
    if client is not None:
        try:
            member = f"{now:.6f}-{random.randint(100000, 999999)}"
            allowed = await client.eval(
                _LUA_RPM_SCRIPT,
                1,
                REDIS_RPM_KEY,
                str(now),
                str(window_start),
                str(rpm_limit),
                member,
            )
            return int(allowed) == 1
        except Exception:
            pass

    # Process-local fallback if Redis is temporarily unavailable
    async with _local_lock:
        while _local_timestamps and _local_timestamps[0] < window_start:
            _local_timestamps.popleft()
        if len(_local_timestamps) >= rpm_limit:
            return False
        _local_timestamps.append(now)
        return True


def _is_retryable_error(exc: Exception) -> bool:
    status_code = getattr(exc, "status_code", None) or getattr(
        getattr(exc, "response", None), "status_code", None
    )
    if isinstance(status_code, int):
        return status_code in (429, 503)

    msg = str(exc).lower()
    if any(
        perm in msg
        for perm in (
            "400",
            "401",
            "403",
            "404",
            "invalid api key",
            "api_key_invalid",
            "invalid_argument",
            "malformed",
        )
    ):
        return False
    return any(
        code in msg
        for code in (
            "429",
            "503",
            "rate limit",
            "resource exhausted",
            "unavailable",
            "timeout",
            "timed out",
            "remoteprotocolerror",
            "server disconnected",
            "connecterror",
            "readerror",
            "connection reset",
        )
    )


def _extract_retry_after(exc: Exception) -> float | None:
    raw = getattr(exc, "retry_after", None)
    if raw is None:
        headers = getattr(getattr(exc, "response", None), "headers", None)
        if headers and hasattr(headers, "get"):
            raw = headers.get("Retry-After") or headers.get("retry-after")
    if raw is None:
        return None
    try:
        val = float(raw)
        return max(0.05, min(val, 10.0))
    except (TypeError, ValueError):
        return None


async def invoke_with_backoff(
    fn: Callable[..., Awaitable[T]],
    *args: Any,
    max_retries: int = 2,
    raise_on_error: bool = False,
    **kwargs: Any,
) -> T | None:
    """Acquire an RPM slot and invoke an async LLM call with Retry-After + backoff."""
    allowed = await acquire_llm_slot()
    if not allowed:
        logger.warning("LLM RPM slot exhausted (limit=%s/min)", settings.llm_max_requests_per_minute)
        if raise_on_error:
            raise RuntimeError("429 rate limit: RPM quota exhausted")
        return None

    for attempt in range(max_retries + 1):
        try:
            return await fn(*args, **kwargs)
        except Exception as exc:
            retryable = _is_retryable_error(exc)
            if attempt >= max_retries or not retryable:
                logger.warning(
                    "LLM call failed (attempt=%d, retryable=%s, err_type=%s)",
                    attempt + 1,
                    retryable,
                    type(exc).__name__,
                )
                if raise_on_error:
                    raise
                return None
            retry_after = _extract_retry_after(exc)
            delay = (
                retry_after
                if retry_after is not None
                else (0.6 * (2**attempt)) + random.uniform(0.05, 0.3)
            )
            logger.info("Retrying LLM call after %.2fs (err_type=%s)", delay, type(exc).__name__)
            await asyncio.sleep(delay)

    return None
