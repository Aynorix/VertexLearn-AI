"""Redis helpers: caching, rate limiting, and pub/sub for microservices."""
import os
from typing import Any, Optional

import redis

from shared.errors import ApiError

REDIS_URL = os.getenv("REDIS_URL", "redis://redis:6379/0")

_redis_client: Optional[redis.Redis] = None


def get_redis() -> redis.Redis:
    global _redis_client
    if _redis_client is None:
        _redis_client = redis.Redis.from_url(REDIS_URL, decode_responses=True)
    return _redis_client


def cache_get(key: str) -> Optional[Any]:
    try:
        r = get_redis()
        val = r.get(key)
        return val
    except Exception:
        return None


def cache_set(key: str, value: str, ttl: int = 300) -> bool:
    try:
        r = get_redis()
        r.setex(key, ttl, value)
        return True
    except Exception:
        return False


def cache_delete(pattern: str) -> int:
    try:
        r = get_redis()
        keys = r.keys(pattern)
        if keys:
            return r.delete(*keys)
        return 0
    except Exception:
        return 0


class RateLimiter:
    """Redis-backed sliding window rate limiter with in-memory fallback.

    When Redis is unreachable (e.g. local dev without a Redis server) it falls
    back to a per-process in-memory sliding window so the API keeps working.
    """

    def __init__(self, name: str, limit: int, window_seconds: int = 60):
        self.name = name
        self.limit = limit
        self.window_seconds = window_seconds
        self._hits: dict[str, list[float]] = {}

    def _check_memory(self, identifier: str) -> None:
        now = __import__("time").time()
        bucket = self._hits.setdefault(identifier, [])
        cutoff = now - self.window_seconds
        bucket[:] = [t for t in bucket if t > cutoff]
        if len(bucket) >= self.limit:
            raise ApiError(429, "RATE_LIMITED", "Too many requests", None)
        bucket.append(now)

    def check(self, identifier: str) -> None:
        # Try Redis first; fall back to memory if it is unreachable.
        try:
            r = get_redis()
            key = f"ratelimit:{self.name}:{identifier}"
            now_ms = int(__import__("time").time() * 1000)
            window_start_ms = now_ms - self.window_seconds * 1000

            pipe = r.pipeline()
            pipe.zadd(key, {str(now_ms): now_ms})
            pipe.zremrangebyscore(key, 0, window_start_ms)
            pipe.zcard(key)
            pipe.expire(key, self.window_seconds)
            results = pipe.execute()

            if results[2] > self.limit:
                raise ApiError(429, "RATE_LIMITED", "Too many requests", None)
        except ApiError:
            raise
        except Exception:
            # Redis unavailable -> degrade to in-memory limiter.
            self._check_memory(identifier)