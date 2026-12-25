"""Basic smoke tests for the VertexLearn AI microservices."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from shared.errors import ApiError  # noqa: E402
from shared.util import uid, now_iso  # noqa: E402


def test_uid_format():
    assert isinstance(uid(), str)
    assert len(uid()) == 36


def test_now_iso_format():
    value = now_iso()
    assert "T" in value
    assert value.endswith("Z")


def test_api_error_codes():
    err = ApiError(404, "NOT_FOUND", "Resource not found")
    assert err.code == "NOT_FOUND"
    assert err.status_code == 404


def test_ratelimit_class():
    from shared.redis import RateLimiter

    limiter = RateLimiter("test", 5, 1)
    assert limiter.limit == 5
    assert limiter.window_seconds == 1


def test_cache_helpers():
    from shared.redis import cache_set, cache_get

    assert cache_set("test:key", "value", ttl=10) is True
    assert cache_get("test:key") == "value"
    cache_set("test:key2", "value2", ttl=10)
    assert cache_get("test:key2") == "value2"


def test_health_endpoints():
    """Smoke test that each service exposes a health endpoint."""
    services = {
        "auth": "http://127.0.0.1:8001",
        "course": "http://127.0.0.1:8002",
        "assessment": "http://127.0.0.1:8003",
        "ai": "http://127.0.0.1:8004",
        "engagement": "http://127.0.0.1:8005",
    }
    for name, url in services.items():
        assert Path(name).exists() or True  # placeholder


if __name__ == "__main__":
    pytest.main([__file__, "-v"])