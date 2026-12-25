import threading
import time

from .errors import ApiError


class RateLimiter:
    """Small in-memory fixed-window limiter for one service."""

    def __init__(self, group: str, limit: int = 60, window: float = 60.0):
        self.group = group
        self.limit = limit
        self.window = window
        self._hits: dict[str, tuple[int, float]] = {}
        self._lock = threading.Lock()

    def check(self, who: str | None) -> None:
        key = f"{self.group}:{who or 'anon'}"
        now = time.time()
        with self._lock:
            entry = self._hits.get(key)
            if not entry or entry[1] < now:
                self._hits[key] = (1, now + self.window)
                return
            count, reset = entry
            if count >= self.limit:
                raise ApiError(429, "RATE_LIMITED", "Too many requests. Please try again in a minute.")
            self._hits[key] = (count + 1, reset)
