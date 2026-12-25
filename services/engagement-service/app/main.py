"""Engagement service: notifications, badges, streaks, forum and moderation."""
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Body, Depends, FastAPI, Request, Response

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.auth import get_current_user, require_internal, require_roles  # noqa: E402
from shared.clients import fetch_course_titles, fetch_users, svc_get  # noqa: E402
from shared.config import COURSE_SERVICE_URL, ROLE_SUPER_ADMIN  # noqa: E402
from shared.db import close_pool  # noqa: E402
from shared.errors import ApiError, install_error_handlers  # noqa: E402
from shared.logging import add_metrics_endpoint, get_logger, log_request_middleware, setup_logging  # noqa: E402
from shared.redis import cache_get, cache_set  # noqa: E402
from shared.util import now_iso, today_iso, uid, yesterday_iso  # noqa: E402

from .store import store  # noqa: E402

setup_logging("engagement-service")
logger = get_logger("engagement-service")


@asynccontextmanager
async def engagement_lifespan(app: FastAPI):
    yield
    close_pool()


app = FastAPI(title="VertexLearn Engagement Service", version="1.0.0", lifespan=engagement_lifespan)
install_error_handlers(app)
add_metrics_endpoint(app)


@app.middleware("http")
async def logging_middleware(request: Request, call_next):
    return await log_request_middleware(request, call_next, logger)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def touch_streak_record(user_id: str) -> dict:
    rows = store.table("streaks")
    streak = next((s for s in rows if s.get("user_id") == user_id), None)
    if not streak:
        streak = {"user_id": user_id, "current_streak": 0, "longest_streak": 0, "last_active_date": None}
        rows.append(streak)
    if streak.get("last_active_date") == today_iso():
        return streak
    if streak.get("last_active_date") == yesterday_iso():
        streak["current_streak"] = int(streak.get("current_streak") or 0) + 1
    else:
        streak["current_streak"] = 1
    streak["longest_streak"] = max(int(streak.get("longest_streak") or 0), int(streak["current_streak"]))
    streak["last_active_date"] = today_iso()
    if int(streak["current_streak"]) >= 7:
        award_badge_record(user_id, 3)
    return streak


def award_badge_record(user_id: str, badge_id: int) -> None:
    rows = store.table("user_badges")
    if any(b.get("user_id") == user_id and int(b.get("badge_id") or 0) == int(badge_id) for b in rows):
        return
    rows.append({"user_id": user_id, "badge_id": int(badge_id), "earned_at": now_iso()})


def notify_record(user_id: str, title: str, body: str) -> None:
    if not user_id:
        return
    store.table("notifications").append(
        {
            "id": uid(),
            "user_id": user_id,
            "title": title,
            "body": body,
            "is_read": False,
            "created_at": now_iso(),
        }
    )


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------

@app.get("/health")
async def health():
    return {"status": "ok", "service": "engagement-service"}


@app.get("/ready")
async def ready():
    return {"status": "ready", "service": "engagement-service"}


@app.get("/api/v1/threads")
async def list_all_threads(_user: dict = Depends(get_current_user)):
    threads = sorted(
        (t for t in store.table("discussion_threads")),
        key=lambda t: str(t.get("created_at") or ""),
        reverse=True,
    )
    authors = await fetch_users([t.get("created_by") for t in threads])
    posts = store.table("discussion_posts")
    result = []
    for thread in threads:
        thread_posts = sorted(
            (p for p in posts if p.get("thread_id") == thread.get("id")),
            key=lambda p: str(p.get("created_at") or ""),
        )
        result.append(
            {
                **thread,
                "author_name": (authors.get(thread.get("created_by")) or {}).get("full_name") or "User",
                "posts_count": len(thread_posts),
                "first_post": (thread_posts[0].get("content") if thread_posts else "") or "",
                "course_title": "",
            }
        )
    return result


# ---------------------------------------------------------------------------
# Community: threads and posts
# ---------------------------------------------------------------------------

@app.get("/api/v1/courses/{course_id}/threads")
async def list_threads(course_id: str, _user: dict = Depends(get_current_user)):
    cache_key = f"threads:{course_id}"
    try:
        cached = cache_get(cache_key)
        if cached:
            import json
            return json.loads(cached)
    except Exception:
        pass
    threads = sorted(
        (t for t in store.table("discussion_threads") if t.get("course_id") == course_id),
        key=lambda t: str(t.get("created_at") or ""),
        reverse=True,
    )
    authors = await fetch_users([t.get("created_by") for t in threads])
    posts = store.table("discussion_posts")
    result = []
    for thread in threads:
        thread_posts = sorted(
            (p for p in posts if p.get("thread_id") == thread.get("id")),
            key=lambda p: str(p.get("created_at") or ""),
        )
        result.append(
            {
                **thread,
                "author_name": (authors.get(thread.get("created_by")) or {}).get("full_name") or "User",
                "posts_count": len(thread_posts),
                "first_post": (thread_posts[0].get("content") if thread_posts else "") or "",
            }
        )
    try:
        cache_set(cache_key, __import__("json").dumps(result), ttl=120)
    except Exception:
        pass
    return result


@app.post("/api/v1/threads", status_code=201)
async def create_global_thread(body: dict = Body(default={}), user: dict = Depends(get_current_user)):
    title = str(body.get("title") or "").strip()
    if not title:
        raise ApiError(400, "VALIDATION_ERROR", "title is required", "title")
    content = str(body.get("content") or "").strip()
    thread = {
        "id": uid(),
        "course_id": None,
        "created_by": user["id"],
        "title": title,
        "created_at": now_iso(),
    }
    store.table("discussion_threads").append(thread)
    if content:
        store.table("discussion_posts").append(
            {
                "id": uid(),
                "thread_id": thread["id"],
                "user_id": user["id"],
                "content": content,
                "is_flagged": False,
                "created_at": now_iso(),
            }
        )
    store.save()
    return thread


@app.post("/api/v1/courses/{course_id}/threads", status_code=201)
async def create_thread(course_id: str, body: dict = Body(default={}), user: dict = Depends(get_current_user)):
    await svc_get(COURSE_SERVICE_URL, f"/internal/courses/{course_id}")
    title = str(body.get("title") or "").strip()
    if not title:
        raise ApiError(400, "VALIDATION_ERROR", "title is required", "title")
    content = str(body.get("content") or "").strip()
    thread = {
        "id": uid(),
        "course_id": course_id,
        "created_by": user["id"],
        "title": title,
        "created_at": now_iso(),
    }
    store.table("discussion_threads").append(thread)
    if content:
        store.table("discussion_posts").append(
            {
                "id": uid(),
                "thread_id": thread["id"],
                "user_id": user["id"],
                "content": content,
                "is_flagged": False,
                "created_at": now_iso(),
            }
        )
    store.save()
    return thread


@app.get("/api/v1/threads/{thread_id}")
async def get_thread(thread_id: str, _user: dict = Depends(get_current_user)):
    thread = next((t for t in store.table("discussion_threads") if t.get("id") == thread_id), None)
    if not thread:
        raise ApiError(404, "NOT_FOUND", "Thread not found")
    thread_posts = sorted(
        (p for p in store.table("discussion_posts") if p.get("thread_id") == thread_id),
        key=lambda p: str(p.get("created_at") or ""),
    )
    authors = await fetch_users([thread.get("created_by"), *[p.get("user_id") for p in thread_posts]])
    posts = [
        {**p, "author_name": (authors.get(p.get("user_id")) or {}).get("full_name") or "User"}
        for p in thread_posts
    ]
    return {
        **thread,
        "author_name": (authors.get(thread.get("created_by")) or {}).get("full_name") or "User",
        "posts": posts,
    }


@app.post("/api/v1/threads/{thread_id}/posts", status_code=201)
async def add_post(thread_id: str, body: dict = Body(default={}), user: dict = Depends(get_current_user)):
    thread = next((t for t in store.table("discussion_threads") if t.get("id") == thread_id), None)
    if not thread:
        raise ApiError(404, "NOT_FOUND", "Thread not found")
    content = str(body.get("content") or "").strip()
    if not content:
        raise ApiError(400, "VALIDATION_ERROR", "content is required", "content")
    post = {
        "id": uid(),
        "thread_id": thread_id,
        "user_id": user["id"],
        "content": content,
        "is_flagged": False,
        "created_at": now_iso(),
    }
    store.table("discussion_posts").append(post)
    if thread.get("created_by") != user["id"]:
        notify_record(
            thread.get("created_by"),
            "New reply to your thread",
            f'Someone replied to "{thread.get("title")}".',
        )
    store.save()
    return post


@app.post("/api/v1/posts/{post_id}/report")
async def report_post(post_id: str, _user: dict = Depends(get_current_user)):
    post = next((p for p in store.table("discussion_posts") if p.get("id") == post_id), None)
    if not post:
        raise ApiError(404, "NOT_FOUND", "Post not found")
    post["is_flagged"] = True
    store.save()
    return {**post, "reported": True}


# ---------------------------------------------------------------------------
# Notifications, badges and streaks
# ---------------------------------------------------------------------------

@app.get("/api/v1/notifications/me")
async def my_notifications(user: dict = Depends(get_current_user)):
    rows = [n for n in store.table("notifications") if n.get("user_id") == user["id"]]
    return sorted(rows, key=lambda n: str(n.get("created_at") or ""), reverse=True)


@app.put("/api/v1/notifications/{notification_id}/read")
async def mark_notification_read(notification_id: str, user: dict = Depends(get_current_user)):
    row = next(
        (
            n
            for n in store.table("notifications")
            if n.get("id") == notification_id and n.get("user_id") == user["id"]
        ),
        None,
    )
    if not row:
        raise ApiError(404, "NOT_FOUND", "Notification not found")
    row["is_read"] = True
    store.save()
    return row


@app.put("/api/v1/notifications/read-all")
async def mark_all_notifications_read(user: dict = Depends(get_current_user)):
    for row in store.table("notifications"):
        if row.get("user_id") == user["id"]:
            row["is_read"] = True
    store.save()
    return {"ok": True}


@app.get("/api/v1/users/me/badges")
async def my_badges(user: dict = Depends(get_current_user)):
    badges = {int(b.get("id") or 0): b for b in store.table("badges")}
    result = []
    for earned in store.table("user_badges"):
        if earned.get("user_id") != user["id"]:
            continue
        badge = badges.get(int(earned.get("badge_id") or 0))
        if badge:
            result.append({**badge, "earned_at": earned.get("earned_at")})
    return result


@app.get("/api/v1/users/me/streak")
async def my_streak(user: dict = Depends(get_current_user)):
    streak = next((s for s in store.table("streaks") if s.get("user_id") == user["id"]), None)
    if not streak:
        streak = {"user_id": user["id"], "current_streak": 0, "longest_streak": 0, "last_active_date": None}
        store.table("streaks").append(streak)
        store.save()
    return streak


# ---------------------------------------------------------------------------
# Super Admin moderation
# ---------------------------------------------------------------------------

@app.get("/api/v1/admin/moderation/flagged-posts")
async def flagged_posts(_admin: dict = Depends(require_roles(ROLE_SUPER_ADMIN))):
    flagged = [p for p in store.table("discussion_posts") if p.get("is_flagged") is True]
    threads = {t.get("id"): t for t in store.table("discussion_threads")}
    course_ids = [threads.get(p.get("thread_id"), {}).get("course_id") for p in flagged]
    authors = await fetch_users([p.get("user_id") for p in flagged])
    titles = await fetch_course_titles(course_ids)
    result = []
    for post in flagged:
        thread = threads.get(post.get("thread_id")) or {}
        result.append(
            {
                **post,
                "thread_title": thread.get("title") or "Thread",
                "course_title": titles.get(thread.get("course_id")) or "Course",
                "author_name": (authors.get(post.get("user_id")) or {}).get("full_name") or "User",
            }
        )
    return result


@app.put("/api/v1/admin/posts/{post_id}/dismiss")
async def dismiss_post(post_id: str, _admin: dict = Depends(require_roles(ROLE_SUPER_ADMIN))):
    post = next((p for p in store.table("discussion_posts") if p.get("id") == post_id), None)
    if not post:
        raise ApiError(404, "NOT_FOUND", "Post not found")
    post["is_flagged"] = False
    store.save()
    return post


@app.delete("/api/v1/admin/posts/{post_id}", status_code=204)
async def delete_post(post_id: str, _admin: dict = Depends(require_roles(ROLE_SUPER_ADMIN))):
    rows = store.table("discussion_posts")
    idx = next((i for i, p in enumerate(rows) if p.get("id") == post_id), -1)
    if idx == -1:
        raise ApiError(404, "NOT_FOUND", "Post not found")
    rows.pop(idx)
    store.save()
    return Response(status_code=204)


# ---------------------------------------------------------------------------
# Internal endpoints (service to service only)
# ---------------------------------------------------------------------------

@app.post("/internal/notify", dependencies=[Depends(require_internal)])
async def internal_notify(body: dict = Body(default={})):
    notify_record(str(body.get("user_id") or ""), str(body.get("title") or ""), str(body.get("body") or ""))
    store.save()
    return {"ok": True}


@app.post("/internal/notify-bulk", dependencies=[Depends(require_internal)])
async def internal_notify_bulk(body: dict = Body(default={})):
    title = str(body.get("title") or "")
    text = str(body.get("body") or "")
    for user_id in body.get("user_ids") or []:
        notify_record(str(user_id), title, text)
    store.save()
    return {"ok": True}


@app.post("/internal/badges/award", dependencies=[Depends(require_internal)])
async def internal_award_badge(body: dict = Body(default={})):
    award_badge_record(str(body.get("user_id") or ""), int(body.get("badge_id") or 0))
    store.save()
    return {"ok": True}


@app.post("/internal/streak/touch", dependencies=[Depends(require_internal)])
async def internal_touch_streak(body: dict = Body(default={})):
    streak = touch_streak_record(str(body.get("user_id") or ""))
    store.save()
    return streak


@app.post("/internal/users/{user_id}/welcome", dependencies=[Depends(require_internal)])
async def internal_welcome(user_id: str):
    rows = store.table("streaks")
    if not any(s.get("user_id") == user_id for s in rows):
        rows.append(
            {
                "user_id": user_id,
                "current_streak": 1,
                "longest_streak": 1,
                "last_active_date": today_iso(),
            }
        )
    notify_record(
        user_id,
        "Welcome to VertexLearn AI",
        "Start a course and ask the AI tutor your first question.",
    )
    store.save()
    return {"ok": True}


@app.get("/internal/stats", dependencies=[Depends(require_internal)])
async def internal_stats():
    return {
        "dau": sum(1 for s in store.table("streaks") if s.get("last_active_date") == today_iso()),
    }
