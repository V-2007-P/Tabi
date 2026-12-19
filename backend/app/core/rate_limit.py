"""Redis-backed distributed sliding-window rate limiter for authentication endpoints."""

import asyncio
from collections import defaultdict, deque
import hashlib
import time
import uuid

from fastapi import HTTPException, Request, status
import redis.asyncio as aioredis

from app.core.config import settings

_auth_redis_client: aioredis.Redis | None = None
_local_lock = asyncio.Lock()
_local_buckets: dict[str, deque[float]] = defaultdict(deque)

_LUA_SLIDING_WINDOW = """
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_start = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
local ttl = tonumber(ARGV[5])

redis.call('ZREMRANGEBYSCORE', key, '-inf', window_start)
local count = redis.call('ZCARD', key)
if count >= limit then
  return 0
end
redis.call('ZADD', key, now, member)
redis.call('EXPIRE', key, ttl)
return 1
"""


def _get_redis() -> aioredis.Redis | None:
    global _auth_redis_client
    if _auth_redis_client is not None:
        return _auth_redis_client
    url = (settings.redis_url or "").strip()
    if not url:
        return None
    _auth_redis_client = aioredis.from_url(url, decode_responses=True)
    return _auth_redis_client


def _extract_client_ip(request: Request) -> str:
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


async def enforce_auth_rate_limit(
    request: Request,
    *,
    scope: str,
    identifier: str | None = None,
) -> None:
    """Enforce per-scope sliding-window rate limit using Redis with process-local fallback."""
    limit = max(1, settings.auth_rate_limit_max_attempts)
    window = max(1, settings.auth_rate_limit_window_seconds)
    ip = _extract_client_ip(request)
    raw_subject = f"{ip}:{identifier}" if identifier else ip
    subject_hash = hashlib.sha256(raw_subject.encode("utf-8")).hexdigest()[:24]
    redis_key = f"tabi:auth:rl:{scope}:{subject_hash}"

    now = time.time()
    window_start = now - window
    allowed = False

    client = _get_redis()
    if client is not None:
        try:
            res = await client.eval(
                _LUA_SLIDING_WINDOW,
                1,
                redis_key,
                str(now),
                str(window_start),
                str(limit),
                f"{now}:{uuid.uuid4().hex[:8]}",
                str(window + 10),
            )
            allowed = bool(int(res) == 1)
        except Exception:
            allowed = await _local_fallback(redis_key, now, window_start, limit)
    else:
        allowed = await _local_fallback(redis_key, now, window_start, limit)

    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many authentication attempts. Please wait a moment and try again.",
        )


async def _local_fallback(
    bucket_key: str,
    now: float,
    window_start: float,
    limit: int,
) -> bool:
    async with _local_lock:
        dq = _local_buckets[bucket_key]
        while dq and dq[0] <= window_start:
            dq.popleft()
        if len(dq) >= limit:
            return False
        dq.append(now)
        return True


def reset_local_auth_rate_limits() -> None:
    """Clear in-process rate limit buckets (test helper)."""
    _local_buckets.clear()
