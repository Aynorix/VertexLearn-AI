"""HTTP helpers for calls between microservices."""
from typing import Any

import httpx

from .config import AUTH_SERVICE_URL, COURSE_SERVICE_URL, ENGAGEMENT_SERVICE_URL, INTERNAL_API_KEY
from .errors import ApiError


def internal_headers() -> dict:
    return {"X-Internal-Key": INTERNAL_API_KEY}


async def svc_request(method: str, url: str, *, payload: Any = None, params: dict | None = None, timeout: float = 10.0) -> Any:
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            r = await client.request(method, url, json=payload, params=params, headers=internal_headers())
    except httpx.HTTPError as exc:
        print(f"[upstream] {method} {url} failed: {exc!r}", flush=True)
        raise ApiError(503, "SERVICE_UNAVAILABLE", "A required service is not reachable") from exc
    if r.status_code >= 400:
        try:
            err = (r.json() or {}).get("error") or {}
        except Exception:
            err = {}
        status = r.status_code if r.status_code < 500 else 502
        raise ApiError(
            status,
            err.get("code") or "UPSTREAM_ERROR",
            err.get("message") or "A required service returned an error",
        )
    if r.status_code == 204 or not r.content:
        return None
    return r.json()


async def svc_get(base: str, path: str, params: dict | None = None, timeout: float = 10.0) -> Any:
    return await svc_request("GET", f"{base}{path}", params=params, timeout=timeout)


async def svc_post(base: str, path: str, payload: Any = None, timeout: float = 20.0) -> Any:
    return await svc_request("POST", f"{base}{path}", payload=payload, timeout=timeout)


async def svc_put(base: str, path: str, payload: Any = None, timeout: float = 10.0) -> Any:
    return await svc_request("PUT", f"{base}{path}", payload=payload, timeout=timeout)


async def fetch_users(ids: list[str]) -> dict[str, dict]:
    unique = [i for i in dict.fromkeys(ids) if i]
    if not unique:
        return {}
    try:
        users = await svc_post(AUTH_SERVICE_URL, "/internal/users/batch", {"ids": unique}, timeout=6.0)
    except ApiError as exc:
        print(f"[users] batch lookup failed: {exc.message}", flush=True)
        return {}
    return {u["id"]: u for u in (users or [])}


async def fetch_course_titles(ids: list[str]) -> dict[str, str]:
    unique = [i for i in dict.fromkeys(ids) if i]
    if not unique:
        return {}
    try:
        rows = await svc_post(COURSE_SERVICE_URL, "/internal/courses/titles", {"ids": unique}, timeout=6.0)
    except ApiError as exc:
        print(f"[courses] title lookup failed: {exc.message}", flush=True)
        return {}
    return {r["id"]: r["title"] for r in (rows or [])}


# ---------------------------------------------------------------------------
# Best-effort event calls to the Engagement service.
# A failure here must not break the main request.
# ---------------------------------------------------------------------------

async def notify_user(user_id: str, title: str, body: str) -> None:
    if not user_id:
        return
    try:
        await svc_post(
            ENGAGEMENT_SERVICE_URL,
            "/internal/notify",
            {"user_id": user_id, "title": title, "body": body},
            timeout=5.0,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"[notify] failed for {user_id}: {exc!r}", flush=True)


async def notify_users(user_ids: list[str], title: str, body: str) -> None:
    unique = [u for u in dict.fromkeys(user_ids) if u]
    if not unique:
        return
    try:
        await svc_post(
            ENGAGEMENT_SERVICE_URL,
            "/internal/notify-bulk",
            {"user_ids": unique, "title": title, "body": body},
            timeout=6.0,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"[notify-bulk] failed: {exc!r}", flush=True)


async def award_badge(user_id: str, badge_id: int) -> None:
    if not user_id:
        return
    try:
        await svc_post(
            ENGAGEMENT_SERVICE_URL,
            "/internal/badges/award",
            {"user_id": user_id, "badge_id": badge_id},
            timeout=5.0,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"[badge] failed for {user_id}: {exc!r}", flush=True)


async def touch_streak(user_id: str):
    if not user_id:
        return None
    try:
        return await svc_post(
            ENGAGEMENT_SERVICE_URL,
            "/internal/streak/touch",
            {"user_id": user_id},
            timeout=5.0,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"[streak] failed for {user_id}: {exc!r}", flush=True)
        return None
