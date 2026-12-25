"""Central authorization helpers.

Every microservice asks the Auth service who the caller is. The Auth service
is the only owner of users, roles and tokens.
"""
import httpx
from fastapi import Depends, Request

from .config import AUTH_SERVICE_URL, INTERNAL_API_KEY
from .errors import ApiError


def extract_token(request: Request) -> str | None:
    header = request.headers.get("authorization", "")
    if header.lower().startswith("bearer "):
        token = header[7:].strip()
        if token:
            return token
    token = request.query_params.get("token")
    return token or None


async def get_current_user(request: Request) -> dict:
    token = extract_token(request)
    if not token:
        raise ApiError(401, "UNAUTHORIZED", "Missing access token")
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get(
                f"{AUTH_SERVICE_URL}/api/v1/auth/verify",
                headers={"Authorization": f"Bearer {token}"},
            )
    except httpx.HTTPError as exc:
        raise ApiError(503, "SERVICE_UNAVAILABLE", "Auth service is not reachable") from exc
    if r.status_code != 200:
        try:
            err = (r.json() or {}).get("error") or {}
        except Exception:
            err = {}
        raise ApiError(
            r.status_code,
            err.get("code") or "UNAUTHORIZED",
            err.get("message") or "Invalid or expired token",
        )
    return r.json()


def require_roles(*roles: str):
    async def dependency(user: dict = Depends(get_current_user)) -> dict:
        user_roles = user.get("roles") or []
        if not any(role in user_roles for role in roles):
            raise ApiError(403, "FORBIDDEN", "You do not have permission to do this")
        return user

    return dependency


def require_internal(request: Request) -> None:
    if request.headers.get("x-internal-key") != INTERNAL_API_KEY:
        raise ApiError(403, "FORBIDDEN", "This endpoint is for internal service calls")
