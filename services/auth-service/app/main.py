"""Auth service: authentication, tokens, roles and user administration.

Roles: student, instructor, super_admin.
Data: services/auth-service/data/auth-service.xlsx (dummy data in Excel).
"""
import hashlib
import hmac
import re
import secrets
import sys
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

import jwt
from fastapi import Body, Depends, FastAPI, Request, Response

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.auth import extract_token, require_internal  # noqa: E402
from shared.clients import svc_post  # noqa: E402
from shared.config import (  # noqa: E402
    ENGAGEMENT_SERVICE_URL,
    JWT_ACCESS_EXPIRES_IN,
    JWT_ACCESS_SECRET,
    JWT_REFRESH_EXPIRES_IN,
    ALL_ROLES,
    ROLE_INSTRUCTOR,
    ROLE_STUDENT,
    ROLE_SUPER_ADMIN,
)
from shared.db import close_pool  # noqa: E402
from shared.errors import ApiError, install_error_handlers  # noqa: E402
from shared.logging import add_metrics_endpoint, get_logger, log_request_middleware, setup_logging  # noqa: E402
from shared.redis import RateLimiter  # noqa: E402
from shared.util import now_iso, uid  # noqa: E402

from .store import store  # noqa: E402

setup_logging("auth-service")
logger = get_logger("auth-service")


@asynccontextmanager
async def lifespan(app: FastAPI):
    yield
    close_pool()


app = FastAPI(title="VertexLearn Auth Service", version="1.0.0", lifespan=lifespan)
install_error_handlers(app)
add_metrics_endpoint(app)


@app.middleware("http")
async def logging_middleware(request: Request, call_next):
    return await log_request_middleware(request, call_next, logger)

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
auth_limiter = RateLimiter("auth", 40)


# ---------------------------------------------------------------------------
# Password + token helpers
# ---------------------------------------------------------------------------

def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1, dklen=64, maxmem=64 * 1024 * 1024
    ).hex()
    return f"{salt}:{digest}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt, expected = str(stored).split(":", 1)
        candidate = hashlib.scrypt(
            password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1, dklen=64, maxmem=64 * 1024 * 1024
        ).hex()
        return hmac.compare_digest(candidate, expected)
    except Exception:  # noqa: BLE001
        return False


def duration_seconds(value: str) -> int:
    match = re.match(r"^(\d+)([dhm])$", (value or "").strip())
    if not match:
        return 30 * 86400
    amount = int(match.group(1))
    return amount * {"d": 86400, "h": 3600, "m": 60}[match.group(2)]


def _refresh_expiry_iso() -> str:
    expires = datetime.now(timezone.utc) + timedelta(seconds=duration_seconds(JWT_REFRESH_EXPIRES_IN))
    return expires.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def public_user(user: dict) -> dict:
    return {
        "id": user.get("id"),
        "full_name": user.get("full_name"),
        "email": user.get("email"),
        "roles": user.get("roles") or [],
        "avatar_url": user.get("avatar_url"),
        "is_active": user.get("is_active") is not False,
        "created_at": user.get("created_at"),
    }


def sign_access(user: dict) -> str:
    now = int(time.time())
    return jwt.encode(
        {
            "sub": user["id"],
            "roles": user.get("roles") or [],
            "type": "access",
            "iat": now,
            "exp": now + duration_seconds(JWT_ACCESS_EXPIRES_IN),
        },
        JWT_ACCESS_SECRET,
        algorithm="HS256",
    )


def issue_tokens(user: dict) -> dict:
    access = sign_access(user)
    refresh = secrets.token_hex(40)
    store.table("refresh_tokens").append(
        {
            "id": uid(),
            "user_id": user["id"],
            "token_hash": hashlib.sha256(refresh.encode("utf-8")).hexdigest(),
            "expires_at": _refresh_expiry_iso(),
            "revoked_at": None,
        }
    )
    return {"accessToken": access, "refreshToken": refresh}


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def audit(actor_id: str | None, action: str, entity: str, entity_id: str, metadata: dict | None = None) -> None:
    store.table("audit_logs").append(
        {
            "id": uid(),
            "actor_id": actor_id,
            "action": action,
            "entity": entity,
            "entity_id": entity_id,
            "metadata": metadata or {},
            "created_at": now_iso(),
        }
    )


def sync_relational_user_create(user: dict) -> None:
    if getattr(store, "backend", None) == "postgres":
        store.create_relational_user(user)


# ---------------------------------------------------------------------------
# Dependencies
# ---------------------------------------------------------------------------

def rate_limit(request: Request) -> None:
    auth_limiter.check(request.client.host if request.client else "anon")


def current_user(request: Request) -> dict:
    """Verify the access token locally. Only this service owns the JWT secret."""
    token = extract_token(request)
    if not token:
        raise ApiError(401, "UNAUTHORIZED", "Missing access token")
    try:
        payload = jwt.decode(token, JWT_ACCESS_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError as exc:
        raise ApiError(401, "UNAUTHORIZED", "Invalid or expired token") from exc
    if payload.get("type") != "access":
        raise ApiError(401, "UNAUTHORIZED", "Invalid or expired token")
    user = next((u for u in store.table("users") if u.get("id") == payload.get("sub")), None)
    if not user:
        raise ApiError(401, "UNAUTHORIZED", "User not found")
    if user.get("is_active") is False:
        raise ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended")
    return user


def super_admin(user: dict = Depends(current_user)) -> dict:
    if ROLE_SUPER_ADMIN not in (user.get("roles") or []):
        raise ApiError(403, "FORBIDDEN", "You do not have permission to do this")
    return user


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------

@app.get("/health")
async def health():
    return {"status": "ok", "service": "auth-service"}


@app.get("/ready")
async def ready():
    return {"status": "ready", "service": "auth-service"}


# ---------------------------------------------------------------------------
# Auth endpoints
# ---------------------------------------------------------------------------

@app.post("/api/v1/auth/register", status_code=201, dependencies=[Depends(rate_limit)])
async def register(_admin: dict = Depends(super_admin), body: dict = Body(default={})):
    full_name = str(body.get("full_name") or "").strip()
    email = str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")
    role = str(body.get("role") or ROLE_STUDENT).strip().lower()
    if not full_name:
        raise ApiError(400, "VALIDATION_ERROR", "Full name is required", "full_name")
    if not EMAIL_RE.match(email):
        raise ApiError(400, "VALIDATION_ERROR", "email must be a valid email address", "email")
    if len(password) < 8:
        raise ApiError(400, "VALIDATION_ERROR", "Password must be at least 8 characters", "password")
    if role not in ALL_ROLES:
        raise ApiError(400, "VALIDATION_ERROR", "role must be student, instructor or super_admin", "role")
    if any((u.get("email") or "").lower() == email for u in store.table("users")):
        raise ApiError(409, "EMAIL_TAKEN", "An account with this email already exists", "email")

    user = {
        "id": uid(),
        "full_name": full_name,
        "email": email,
        "password_hash": hash_password(password),
        "roles": [role],
        "avatar_url": None,
        "is_active": True,
        "created_at": now_iso(),
    }
    sync_relational_user_create(user)
    store.table("users").append(user)
    tokens = issue_tokens(user)
    store.save()

    # Best effort: create the learner streak and welcome notification.
    try:
        await svc_post(ENGAGEMENT_SERVICE_URL, f"/internal/users/{user['id']}/welcome", {}, timeout=5.0)
    except Exception as exc:  # noqa: BLE001
        print(f"[welcome] engagement call failed: {exc!r}", flush=True)
    return {"user": public_user(user), **tokens}


@app.post("/api/v1/auth/login", dependencies=[Depends(rate_limit)])
async def login(body: dict = Body(default={})):
    email = str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")
    if not email or not password:
        raise ApiError(400, "VALIDATION_ERROR", "email and password are required")
    user = next((u for u in store.table("users") if (u.get("email") or "").lower() == email), None)
    if not user or not verify_password(password, user.get("password_hash") or ""):
        raise ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password")
    if user.get("is_active") is False:
        raise ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended")
    tokens = issue_tokens(user)
    store.save()
    return {"user": public_user(user), **tokens}


@app.post("/api/v1/auth/refresh", dependencies=[Depends(rate_limit)])
async def refresh(body: dict = Body(default={})):
    refresh_token = body.get("refreshToken")
    if not refresh_token:
        raise ApiError(400, "VALIDATION_ERROR", "refreshToken is required")
    token_hash = _hash_token(str(refresh_token))
    stored = next((t for t in store.table("refresh_tokens") if t.get("token_hash") == token_hash), None)
    if not stored or stored.get("revoked_at"):
        raise ApiError(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid or expired")
    try:
        expires = datetime.fromisoformat(str(stored.get("expires_at")).replace("Z", "+00:00"))
        if expires.timestamp() < time.time():
            raise ApiError(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid or expired")
    except ApiError:
        raise
    except Exception:  # noqa: BLE001
        raise ApiError(401, "INVALID_REFRESH_TOKEN", "Refresh token is invalid or expired")
    user = next((u for u in store.table("users") if u.get("id") == stored.get("user_id")), None)
    if not user or user.get("is_active") is False:
        raise ApiError(403, "ACCOUNT_SUSPENDED", "This account is suspended")
    stored["revoked_at"] = now_iso()
    tokens = issue_tokens(user)
    store.save()
    return {"user": public_user(user), **tokens}


@app.post("/api/v1/auth/logout", status_code=204)
async def logout(body: dict = Body(default={}), user: dict = Depends(current_user)):
    refresh_token = body.get("refreshToken")
    target_hash = _hash_token(str(refresh_token)) if refresh_token else None
    for row in store.table("refresh_tokens"):
        if row.get("user_id") != user["id"] or row.get("revoked_at"):
            continue
        if target_hash is None or row.get("token_hash") == target_hash:
            row["revoked_at"] = now_iso()
    store.save()
    return Response(status_code=204)


@app.get("/api/v1/auth/me")
async def me(user: dict = Depends(current_user)):
    return public_user(user)


@app.get("/api/v1/auth/verify")
async def verify(user: dict = Depends(current_user)):
    """Called by the gateway and every other microservice to authorize a request."""
    return public_user(user)


# ---------------------------------------------------------------------------
# Super Admin user management
# ---------------------------------------------------------------------------

@app.get("/api/v1/admin/users")
async def admin_users(q: str | None = None, _admin: dict = Depends(super_admin)):
    term = (q or "").lower()
    rows = store.table("users")
    return [
        public_user(u)
        for u in rows
        if not term or term in (u.get("full_name") or "").lower() or term in (u.get("email") or "").lower()
    ]


@app.post("/api/v1/admin/users", status_code=201)
async def admin_create_user(body: dict = Body(default={}), admin: dict = Depends(super_admin)):
    full_name = str(body.get("full_name") or "").strip()
    email = str(body.get("email") or "").strip().lower()
    password = str(body.get("password") or "")
    role = str(body.get("role") or "")
    if not full_name:
        raise ApiError(400, "VALIDATION_ERROR", "Full name is required", "full_name")
    if not EMAIL_RE.match(email):
        raise ApiError(400, "VALIDATION_ERROR", "email must be a valid email address", "email")
    if len(password) < 8:
        raise ApiError(400, "VALIDATION_ERROR", "Password must be at least 8 characters", "password")
    if role not in (ROLE_STUDENT, ROLE_INSTRUCTOR):
        raise ApiError(400, "VALIDATION_ERROR", "role must be student or instructor", "role")
    if any((u.get("email") or "").lower() == email for u in store.table("users")):
        raise ApiError(409, "EMAIL_TAKEN", "An account with this email already exists", "email")

    user = {
        "id": uid(),
        "full_name": full_name,
        "email": email,
        "password_hash": hash_password(password),
        "roles": [role],
        "avatar_url": None,
        "is_active": True,
        "created_at": now_iso(),
    }
    sync_relational_user_create(user)
    store.table("users").append(user)
    audit(admin["id"], "user.create", "user", user["id"], {"role": role})
    store.save()
    return public_user(user)


@app.put("/api/v1/admin/users/{user_id}/suspend")
async def admin_suspend(user_id: str, body: dict = Body(default={}), admin: dict = Depends(super_admin)):
    user = next((u for u in store.table("users") if u.get("id") == user_id), None)
    if not user:
        raise ApiError(404, "NOT_FOUND", "User not found")
    if user["id"] == admin["id"]:
        raise ApiError(400, "VALIDATION_ERROR", "You cannot suspend your own account")
    if "is_active" in body and body.get("is_active") is not None:
        next_active = bool(body.get("is_active"))
    else:
        next_active = not (user.get("is_active") is not False)
    if getattr(store, "backend", None) == "postgres":
        store.update_relational_user_active(user.get("email", ""), next_active)
    user["is_active"] = next_active
    audit(admin["id"], "user.activate" if user["is_active"] else "user.suspend", "user", user_id, {})
    store.save()
    return public_user(user)


@app.delete("/api/v1/admin/users/{user_id}", status_code=204)
async def admin_delete_user(user_id: str, admin: dict = Depends(super_admin)):
    if user_id == admin["id"]:
        raise ApiError(400, "VALIDATION_ERROR", "You cannot delete your own account")
    rows = store.table("users")
    idx = next((i for i, u in enumerate(rows) if u.get("id") == user_id), -1)
    if idx == -1:
        raise ApiError(404, "NOT_FOUND", "User not found")
    removed = rows[idx]
    if getattr(store, "backend", None) == "postgres":
        store.delete_relational_user(removed.get("email", ""))
    rows.pop(idx)
    for token in store.table("refresh_tokens"):
        if token.get("user_id") == user_id and not token.get("revoked_at"):
            token["revoked_at"] = now_iso()
    audit(admin["id"], "user.delete", "user", user_id, {"email": removed.get("email")})
    store.save()
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Internal endpoints (service to service only)
# ---------------------------------------------------------------------------

@app.get("/internal/users/{user_id}", dependencies=[Depends(require_internal)])
async def internal_user(user_id: str):
    user = next((u for u in store.table("users") if u.get("id") == user_id), None)
    if not user:
        raise ApiError(404, "NOT_FOUND", "User not found")
    return public_user(user)


@app.post("/internal/users/batch", dependencies=[Depends(require_internal)])
async def internal_users_batch(body: dict = Body(default={})):
    ids = set(body.get("ids") or [])
    return [public_user(u) for u in store.table("users") if u.get("id") in ids]


@app.get("/internal/stats", dependencies=[Depends(require_internal)])
async def internal_stats():
    users = store.table("users")
    return {
        "total_users": len(users),
        "students": sum(1 for u in users if ROLE_STUDENT in (u.get("roles") or [])),
        "instructors": sum(1 for u in users if "instructor" in (u.get("roles") or [])),
        "super_admins": sum(1 for u in users if ROLE_SUPER_ADMIN in (u.get("roles") or [])),
    }
