"""Course service: catalog, modules, lectures, enrollment, progress, notes,
bookmarks, announcements, certificates and course approvals."""
import asyncio
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Body, Depends, FastAPI, File, Form, Request, Response, UploadFile
from fpdf import FPDF

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.auth import get_current_user, require_internal, require_roles  # noqa: E402
from shared.clients import award_badge, fetch_users, notify_user, notify_users, svc_get, touch_streak  # noqa: E402
from shared.config import ASSESSMENT_SERVICE_URL, ROLE_INSTRUCTOR, ROLE_STUDENT, ROLE_SUPER_ADMIN  # noqa: E402
from shared.db import close_pool  # noqa: E402
from shared.errors import ApiError, install_error_handlers  # noqa: E402
from shared.logging import add_metrics_endpoint, get_logger, log_request_middleware, setup_logging  # noqa: E402
from shared.redis import cache_delete, cache_get, cache_set  # noqa: E402
from shared.util import now_iso, uid  # noqa: E402

from .store import store  # noqa: E402

setup_logging("course-service")
logger = get_logger("course-service")


@asynccontextmanager
async def course_lifespan(app: FastAPI):
    yield
    close_pool()


app = FastAPI(title="VertexLearn Course Service", version="1.0.0", lifespan=course_lifespan)
install_error_handlers(app)
add_metrics_endpoint(app)


@app.middleware("http")
async def logging_middleware(request: Request, call_next):
    return await log_request_middleware(request, call_next, logger)

SAMPLE_VIDEO = "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"


# ---------------------------------------------------------------------------
# Domain helpers
# ---------------------------------------------------------------------------

def get_course(course_id: str) -> dict | None:
    return next((c for c in store.table("courses") if c.get("id") == course_id), None)


def get_lecture(lecture_id: str) -> dict | None:
    return next((l for l in store.table("lectures") if l.get("id") == lecture_id), None)


def get_module(module_id: str) -> dict | None:
    return next((m for m in store.table("modules") if m.get("id") == module_id), None)


def course_modules(course_id: str) -> list[dict]:
    return sorted(
        (m for m in store.table("modules") if m.get("course_id") == course_id),
        key=lambda m: int(m.get("order_index") or 0),
    )


def course_lectures(course_id: str) -> list[dict]:
    module_ids = {m.get("id") for m in store.table("modules") if m.get("course_id") == course_id}
    return [l for l in store.table("lectures") if l.get("module_id") in module_ids]


def can_manage_course(user: dict, course: dict) -> bool:
    roles = user.get("roles") or []
    return ROLE_SUPER_ADMIN in roles or (
        ROLE_INSTRUCTOR in roles and course.get("instructor_id") == user.get("id")
    )


def _summary(course: dict, users: dict[str, dict]) -> dict:
    mods = [m for m in store.table("modules") if m.get("course_id") == course.get("id")]
    lectures = course_lectures(course.get("id"))
    instructor = users.get(course.get("instructor_id")) or {}
    last_char = str(course.get("id") or "0")[-1]
    rating = min(5, 4.4 + ((ord(last_char) % 5) / 10))
    return {
        **course,
        "instructor_name": instructor.get("full_name") or "VertexLearn Instructor",
        "modules_count": len(mods),
        "lectures_count": len(lectures),
        "duration_seconds": sum(int(l.get("duration_seconds") or 0) for l in lectures),
        "students_count": sum(
            1 for e in store.table("enrollments") if e.get("course_id") == course.get("id")
        ),
        "rating": rating,
    }


async def _users_for(courses: list[dict]) -> dict[str, dict]:
    return await fetch_users([c.get("instructor_id") for c in courses])


def _detail(course: dict, users: dict[str, dict]) -> dict:
    modules = []
    for module in course_modules(course.get("id")):
        lectures = sorted(
            (l for l in store.table("lectures") if l.get("module_id") == module.get("id")),
            key=lambda l: int(l.get("order_index") or 0),
        )
        modules.append({**module, "lectures": lectures})
    return {**_summary(course, users), "modules": modules}


def audit(actor_id: str, action: str, entity: str, entity_id: str, metadata: dict | None = None) -> None:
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


def recompute_enrollment(enrollment: dict) -> tuple[dict, dict | None]:
    """Recalculate progress. Returns the enrollment and a new certificate (if issued)."""
    lectures = course_lectures(enrollment.get("course_id"))
    completed = [
        p
        for p in store.table("lecture_progress")
        if p.get("enrollment_id") == enrollment.get("id") and p.get("completed") is True
    ]
    total = len(lectures)
    percent = 0 if total == 0 else round(len(completed) / total * 10000) / 100
    enrollment["progress_percent"] = min(100, percent)
    new_cert = None
    if enrollment["progress_percent"] >= 100:
        existing = next(
            (
                c
                for c in store.table("certificates")
                if c.get("user_id") == enrollment.get("user_id")
                and c.get("course_id") == enrollment.get("course_id")
            ),
            None,
        )
        if not existing:
            new_cert = {
                "id": uid(),
                "user_id": enrollment.get("user_id"),
                "course_id": enrollment.get("course_id"),
                "certificate_url": "",
                "issued_at": now_iso(),
            }
            new_cert["certificate_url"] = f"/api/v1/certificates/{new_cert['id']}/download"
            store.table("certificates").append(new_cert)
    return enrollment, new_cert


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------

@app.get("/health")
async def health():
    return {"status": "ok", "service": "course-service"}


@app.get("/ready")
async def ready():
    return {"status": "ready", "service": "course-service"}


# ---------------------------------------------------------------------------
# Catalog
# ---------------------------------------------------------------------------

@app.get("/api/v1/courses")
async def list_courses(category: str | None = None, difficulty: str | None = None, q: str | None = None):
    cache_key = f"catalog:{category}:{difficulty}:{q or ''}"
    try:
        cached = cache_get(cache_key)
        if cached:
            import json
            return json.loads(cached)
    except Exception:
        pass
    courses = [c for c in store.table("courses") if c.get("status") == "approved"]
    if category:
        courses = [c for c in courses if c.get("category") == category]
    if difficulty:
        courses = [c for c in courses if c.get("difficulty") == difficulty]
    if q:
        term = q.lower()
        courses = [
            c
            for c in courses
            if term in (c.get("title") or "").lower() or term in (c.get("description") or "").lower()
        ]
    users = await _users_for(courses)
    result = [_summary(c, users) for c in courses]
    try:
        cache_set(cache_key, __import__("json").dumps(result), ttl=300)
    except Exception:
        pass
    return result


@app.get("/api/v1/courses/{course_id}")
async def course_detail_public(course_id: str):
    course = get_course(course_id)
    if not course:
        raise ApiError(404, "NOT_FOUND", "Course not found")
    users = await _users_for([course])
    return _detail(course, users)


@app.post("/api/v1/courses", status_code=201)
async def create_course(
    body: dict = Body(default={}),
    user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN)),
):
    title = str(body.get("title") or "").strip()
    if not title:
        raise ApiError(400, "VALIDATION_ERROR", "title is required", "title")
    difficulty = body.get("difficulty") if body.get("difficulty") in ("beginner", "intermediate", "advanced") else "beginner"
    is_admin = ROLE_SUPER_ADMIN in (user.get("roles") or [])
    instructor_id = str(body.get("instructor_id") or user["id"]) if is_admin else user["id"]
    status = body.get("status") if (is_admin and body.get("status") in ("approved", "rejected")) else "pending"
    course = {
        "id": uid(),
        "instructor_id": instructor_id,
        "title": title,
        "description": body.get("description") or "",
        "category": body.get("category") or "General",
        "difficulty": difficulty,
        "thumbnail_url": body.get("thumbnail_url") or None,
        "price": float(body.get("price") or 0),
        "status": status,
        "created_at": now_iso(),
    }
    if course["price"].is_integer():
        course["price"] = int(course["price"])
    store.table("courses").append(course)
    audit(user["id"], "course.create", "course", course["id"], {"title": title, "instructor_id": instructor_id})
    # Enroll selected students (instructor or super admin picks who joins)
    student_ids = body.get("student_ids") or []
    if student_ids:
        users_map = await fetch_users(student_ids)
        for sid in student_ids:
            u = users_map.get(sid)
            if not u:
                continue
            if ROLE_STUDENT not in (u.get("roles") or []):
                continue
            if not any(e.get("user_id") == sid and e.get("course_id") == course["id"] for e in store.table("enrollments")):
                store.table("enrollments").append({
                    "id": uid(),
                    "user_id": sid,
                    "course_id": course["id"],
                    "progress_percent": 0,
                    "enrolled_at": now_iso(),
                })
        audit(user["id"], "course.enroll_students", "course", course["id"], {"student_ids": student_ids})
    store.save()
    users = await _users_for([course])
    try:
        cache_delete("catalog:*")
    except Exception:
        pass
    return _summary(course, users)


@app.put("/api/v1/courses/{course_id}")
async def update_course(course_id: str, body: dict = Body(default={}), user: dict = Depends(get_current_user)):
    course = get_course(course_id)
    if not course:
        raise ApiError(404, "NOT_FOUND", "Course not found")
    if not can_manage_course(user, course):
        raise ApiError(403, "FORBIDDEN", "Only the course owner or a super admin can edit this course")
    for field in ("title", "description", "category", "difficulty", "thumbnail_url"):
        if field in body and body[field] is not None:
            course[field] = body[field]
    if "price" in body and body["price"] is not None:
        price = float(body["price"] or 0)
        course["price"] = int(price) if price.is_integer() else price
    if body.get("status") and ROLE_SUPER_ADMIN in (user.get("roles") or []):
        course["status"] = body["status"]
    store.save()
    users = await _users_for([course])
    try:
        cache_delete("catalog:*")
    except Exception:
        pass
    return _summary(course, users)


@app.delete("/api/v1/courses/{course_id}", status_code=204)
async def delete_course(course_id: str, user: dict = Depends(get_current_user)):
    course = get_course(course_id)
    if not course:
        raise ApiError(404, "NOT_FOUND", "Course not found")
    if not can_manage_course(user, course):
        raise ApiError(403, "FORBIDDEN", "Only the course owner or a super admin can delete this course")
    rows = store.table("courses")
    idx = next((i for i, c in enumerate(rows) if c.get("id") == course_id), -1)
    if idx == -1:
        raise ApiError(404, "NOT_FOUND", "Course not found")
    # Cascade-delete related data
    store.table("modules")[:] = [m for m in store.table("modules") if m.get("course_id") != course_id]
    store.table("enrollments")[:] = [e for e in store.table("enrollments") if e.get("course_id") != course_id]
    store.table("certificates")[:] = [c for c in store.table("certificates") if c.get("course_id") != course_id]
    store.table("announcements")[:] = [a for a in store.table("announcements") if a.get("course_id") != course_id]
    store.table("course_approvals")[:] = [a for a in store.table("course_approvals") if a.get("course_id") != course_id]
    module_ids = {m.get("id") for m in store.table("modules") if m.get("course_id") == course_id}
    lecture_ids = [l.get("id") for l in store.table("lectures") if l.get("module_id") in module_ids]
    store.table("lectures")[:] = [l for l in store.table("lectures") if l.get("module_id") in module_ids or l.get("course_id") == course_id]
    store.table("lectures")[:] = [l for l in store.table("lectures") if not (l.get("module_id") in module_ids or l.get("course_id") == course_id)]
    store.table("notes")[:] = [n for n in store.table("notes") if n.get("lecture_id") not in lecture_ids and n.get("course_id") != course_id]
    store.table("bookmarks")[:] = [b for b in store.table("bookmarks") if b.get("lecture_id") not in lecture_ids and b.get("course_id") != course_id]
    store.table("lecture_progress")[:] = [p for p in store.table("lecture_progress") if p.get("course_id") != course_id]
    rows.pop(idx)
    audit(user["id"], "course.delete", "course", course_id, {"title": course.get("title")})
    store.save()
    try:
        cache_delete("catalog:*")
    except Exception:
        pass
    return Response(status_code=204)


@app.post("/api/v1/courses/{course_id}/modules", status_code=201)
async def add_module(
    course_id: str,
    body: dict = Body(default={}),
    user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN)),
):
    course = get_course(course_id)
    if not course:
        raise ApiError(404, "NOT_FOUND", "Course not found")
    if not can_manage_course(user, course):
        raise ApiError(403, "FORBIDDEN", "Not your course")
    title = str(body.get("title") or "").strip()
    if not title:
        raise ApiError(400, "VALIDATION_ERROR", "title is required", "title")
    module = {
        "id": uid(),
        "course_id": course_id,
        "title": title,
        "order_index": len(course_modules(course_id)),
    }
    store.table("modules").append(module)
    store.save()
    return module


@app.post("/api/v1/modules/{module_id}/lectures", status_code=201)
async def add_lecture(
    module_id: str,
    body: dict = Body(default={}),
    user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN)),
):
    module = get_module(module_id)
    if not module:
        raise ApiError(404, "NOT_FOUND", "Module not found")
    course = get_course(module.get("course_id"))
    if not course or not can_manage_course(user, course):
        raise ApiError(403, "FORBIDDEN", "Not your course")
    title = str(body.get("title") or "").strip()
    if not title:
        raise ApiError(400, "VALIDATION_ERROR", "title is required", "title")
    transcript = str(body.get("transcript") or "")
    words = len([w for w in transcript.split() if w])
    order = len([l for l in store.table("lectures") if l.get("module_id") == module_id])
    lecture = {
        "id": uid(),
        "module_id": module_id,
        "title": title,
        "video_url": body.get("video_url") or SAMPLE_VIDEO,
        "transcript": transcript,
        "duration_seconds": int(body.get("duration_seconds") or 0) or max(300, round((words / 140) * 60)),
        "order_index": order,
        "resource_urls": [],
    }
    store.table("lectures").append(lecture)
    store.save()
    return lecture


@app.post("/api/v1/courses/{course_id}/materials", status_code=201)
async def upload_material(
    course_id: str,
    file: UploadFile = File(...),
    module_id: str = Form(default=""),
    user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN)),
):
    course = get_course(course_id)
    if not course:
        raise ApiError(404, "NOT_FOUND", "Course not found")
    if not can_manage_course(user, course):
        raise ApiError(403, "FORBIDDEN", "Not your course")

    MAX_BYTES = 5 * 1024 * 1024
    content = await file.read()
    if len(content) > MAX_BYTES:
        raise ApiError(400, "VALIDATION_ERROR", "File too large (max 5 MB)")

    TEXT_EXTS = {".txt", ".md", ".py", ".js", ".ts", ".html", ".css", ".json", ".csv", ".log", ".xml", ".yaml", ".yml"}
    ext = Path(file.filename or "").suffix.lower()
    if ext not in TEXT_EXTS:
        raise ApiError(400, "VALIDATION_ERROR", f"Unsupported file type {ext or '(none)'}. Upload a text file (.txt, .md, .py, .js, etc.)")

    try:
        transcript = content.decode("utf-8")
    except UnicodeDecodeError:
        raise ApiError(400, "VALIDATION_ERROR", "File is not valid UTF-8 text")

    if not transcript.strip():
        raise ApiError(400, "VALIDATION_ERROR", "File is empty")

    if module_id:
        module = get_module(module_id)
        if not module or module.get("course_id") != course_id:
            raise ApiError(404, "NOT_FOUND", "Module not found")
    else:
        existing = next(
            (m for m in store.table("modules")
             if m.get("course_id") == course_id and m.get("title") == "Course Materials"),
            None,
        )
        if existing:
            module = existing
        else:
            module = {
                "id": uid(),
                "course_id": course_id,
                "title": "Course Materials",
                "order_index": len(course_modules(course_id)),
            }
            store.table("modules").append(module)

    lecture = {
        "id": uid(),
        "module_id": module["id"],
        "title": file.filename or "Untitled material",
        "video_url": SAMPLE_VIDEO,
        "transcript": transcript,
        "duration_seconds": max(300, round((len(transcript.split()) / 140) * 60)),
        "order_index": len([l for l in store.table("lectures") if l.get("module_id") == module["id"]]),
        "resource_urls": [],
    }
    store.table("lectures").append(lecture)
    store.save()

    return lecture


@app.post("/api/v1/courses/{course_id}/approve")
async def approve_course(
    course_id: str,
    body: dict = Body(default={}),
    admin: dict = Depends(require_roles(ROLE_SUPER_ADMIN)),
):
    course = get_course(course_id)
    if not course:
        raise ApiError(404, "NOT_FOUND", "Course not found")
    decision = body.get("decision")
    comment = str(body.get("comment") or "")
    if decision not in ("approved", "rejected"):
        raise ApiError(400, "VALIDATION_ERROR", "decision must be approved or rejected")
    course["status"] = decision
    store.table("course_approvals").append(
        {
            "id": uid(),
            "course_id": course_id,
            "reviewed_by": admin["id"],
            "decision": decision,
            "comment": comment,
            "reviewed_at": now_iso(),
        }
    )
    audit(admin["id"], f"course.{decision}", "course", course_id, {"comment": comment})
    store.save()
    try:
        cache_delete("catalog:*")
    except Exception:
        pass
    if course.get("instructor_id"):
        note = f" Note: {comment}" if comment else ""
        await notify_user(
            course["instructor_id"],
            f"Course {decision}",
            f'Your course "{course.get("title")}" was {decision}.{note}',
        )
    users = await _users_for([course])
    return _summary(course, users)


@app.get("/api/v1/instructor/courses")
async def instructor_courses(user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN))):
    is_admin = ROLE_SUPER_ADMIN in (user.get("roles") or [])
    mine = [c for c in store.table("courses") if is_admin or c.get("instructor_id") == user.get("id")]
    users = await _users_for(mine)
    stats = await asyncio.gather(
        *[svc_get(ASSESSMENT_SERVICE_URL, f"/internal/courses/{c['id']}/quiz-stats") for c in mine],
        return_exceptions=True,
    )
    output = []
    for course, stat in zip(mine, stats):
        enrollments = [e for e in store.table("enrollments") if e.get("course_id") == course.get("id")]
        avg_progress = (
            round(sum(float(e.get("progress_percent") or 0) for e in enrollments) / len(enrollments) * 100) / 100
            if enrollments
            else 0
        )
        if isinstance(stat, Exception):
            stat = {"quiz_attempts": 0, "avg_quiz_score": None}
        lectures = sorted(course_lectures(course.get("id")), key=lambda l: int(l.get("order_index") or 0))
        per_lecture = [
            {
                "lecture_id": l.get("id"),
                "title": l.get("title"),
                "completed": sum(
                    1
                    for p in store.table("lecture_progress")
                    if p.get("lecture_id") == l.get("id") and p.get("completed") is True
                ),
            }
            for l in lectures
        ]
        output.append(
            {
                **_summary(course, users),
                "analytics": {
                    "enrollments": len(enrollments),
                    "avg_progress": avg_progress,
                    "avg_quiz_score": stat.get("avg_quiz_score"),
                    "quiz_attempts": stat.get("quiz_attempts", 0),
                    "per_lecture_completion": per_lecture,
                },
            }
        )
    return output


# ---------------------------------------------------------------------------
# Enrollment and progress
# ---------------------------------------------------------------------------

@app.post("/api/v1/courses/{course_id}/enroll", status_code=201)
async def enroll(course_id: str, user: dict = Depends(require_roles(ROLE_STUDENT))):
    course = get_course(course_id)
    if not course:
        raise ApiError(404, "NOT_FOUND", "Course not found")
    enrollment = next(
        (
            e
            for e in store.table("enrollments")
            if e.get("user_id") == user["id"] and e.get("course_id") == course_id
        ),
        None,
    )
    if not enrollment:
        raise ApiError(403, "NOT_ENROLLED", "You are not enrolled in this course. Your instructor must enroll you first.")
    users = await _users_for([course])
    return {**enrollment, "course": _summary(course, users)}


@app.get("/api/v1/enrollments/me")
async def my_enrollments(user: dict = Depends(get_current_user)):
    mine = [e for e in store.table("enrollments") if e.get("user_id") == user["id"]]
    courses = [c for c in (get_course(e.get("course_id")) for e in mine) if c]
    users = await _users_for(courses)
    by_id = {c["id"]: c for c in courses}
    result = []
    for enrollment in mine:
        course = by_id.get(enrollment.get("course_id"))
        lectures = course_lectures(enrollment.get("course_id"))
        progress = [
            p for p in store.table("lecture_progress") if p.get("enrollment_id") == enrollment.get("id")
        ]
        result.append(
            {
                **enrollment,
                "course": _summary(course, users) if course else None,
                "lectures_total": len(lectures),
                "lectures_completed": sum(1 for p in progress if p.get("completed") is True),
                "lecture_progress": progress,
            }
        )
    return result


@app.post("/api/v1/lectures/{lecture_id}/progress")
async def update_progress(lecture_id: str, body: dict = Body(default={}), user: dict = Depends(require_roles(ROLE_STUDENT))):
    lecture = get_lecture(lecture_id)
    if not lecture:
        raise ApiError(404, "NOT_FOUND", "Lecture not found")
    module = get_module(lecture.get("module_id"))
    course = get_course(module.get("course_id")) if module else None
    enrollment = next(
        (
            e
            for e in store.table("enrollments")
            if e.get("user_id") == user["id"] and e.get("course_id") == (course or {}).get("id")
        ),
        None,
    )
    if not enrollment:
        raise ApiError(403, "NOT_ENROLLED", "Enroll in the course first")

    progress = next(
        (
            p
            for p in store.table("lecture_progress")
            if p.get("enrollment_id") == enrollment["id"] and p.get("lecture_id") == lecture_id
        ),
        None,
    )
    if not progress:
        progress = {
            "id": uid(),
            "enrollment_id": enrollment["id"],
            "lecture_id": lecture_id,
            "watched_seconds": 0,
            "completed": False,
            "last_watched_at": now_iso(),
        }
        store.table("lecture_progress").append(progress)
    if "watched_seconds" in body and body.get("watched_seconds") is not None:
        progress["watched_seconds"] = max(0, float(body["watched_seconds"] or 0))
        if float(progress["watched_seconds"]).is_integer():
            progress["watched_seconds"] = int(progress["watched_seconds"])
    if "completed" in body and body.get("completed") is not None:
        progress["completed"] = bool(body.get("completed"))
    progress["last_watched_at"] = now_iso()

    enrollment, new_cert = recompute_enrollment(enrollment)
    store.save()

    await touch_streak(user["id"])
    if progress.get("completed") is True:
        await award_badge(user["id"], 1)
    if new_cert:
        await award_badge(user["id"], 4)
        await notify_user(
            user["id"],
            "Course completed!",
            f'You completed "{(course or {}).get("title")}". Your certificate is ready.',
        )
    return {"progress": progress, "enrollment": enrollment}


# ---------------------------------------------------------------------------
# Notes and bookmarks
# ---------------------------------------------------------------------------

@app.get("/api/v1/lectures/{lecture_id}/notes")
async def list_notes(lecture_id: str, user: dict = Depends(get_current_user)):
    rows = [
        n
        for n in store.table("notes")
        if n.get("lecture_id") == lecture_id and n.get("user_id") == user["id"]
    ]
    return sorted(rows, key=lambda n: str(n.get("created_at") or ""), reverse=True)


@app.post("/api/v1/lectures/{lecture_id}/notes", status_code=201)
async def add_note(lecture_id: str, body: dict = Body(default={}), user: dict = Depends(get_current_user)):
    content = str(body.get("content") or "").strip()
    if not content:
        raise ApiError(400, "VALIDATION_ERROR", "content is required", "content")
    if not get_lecture(lecture_id):
        raise ApiError(404, "NOT_FOUND", "Lecture not found")
    note = {
        "id": uid(),
        "user_id": user["id"],
        "lecture_id": lecture_id,
        "timestamp_seconds": int(body.get("timestamp_seconds") or 0),
        "content": content,
        "created_at": now_iso(),
    }
    store.table("notes").append(note)
    store.save()
    return note


@app.get("/api/v1/lectures/{lecture_id}/bookmarks")
async def list_bookmarks(lecture_id: str, user: dict = Depends(get_current_user)):
    return [
        b
        for b in store.table("bookmarks")
        if b.get("lecture_id") == lecture_id and b.get("user_id") == user["id"]
    ]


@app.post("/api/v1/lectures/{lecture_id}/bookmarks", status_code=201)
async def add_bookmark(lecture_id: str, body: dict = Body(default={}), user: dict = Depends(get_current_user)):
    if not get_lecture(lecture_id):
        raise ApiError(404, "NOT_FOUND", "Lecture not found")
    bookmark = {
        "id": uid(),
        "user_id": user["id"],
        "lecture_id": lecture_id,
        "timestamp_seconds": int(body.get("timestamp_seconds") or 0),
        "created_at": now_iso(),
    }
    store.table("bookmarks").append(bookmark)
    store.save()
    return bookmark


# ---------------------------------------------------------------------------
# Announcements
# ---------------------------------------------------------------------------

@app.get("/api/v1/courses/{course_id}/announcements")
async def list_announcements(course_id: str, _user: dict = Depends(get_current_user)):
    rows = sorted(
        (a for a in store.table("announcements") if a.get("course_id") == course_id),
        key=lambda a: str(a.get("created_at") or ""),
        reverse=True,
    )
    users = await fetch_users([a.get("posted_by") for a in rows])
    return [
        {**a, "author_name": (users.get(a.get("posted_by")) or {}).get("full_name") or "Instructor"}
        for a in rows
    ]


@app.post("/api/v1/courses/{course_id}/announcements", status_code=201)
async def create_announcement(
    course_id: str,
    body: dict = Body(default={}),
    user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN)),
):
    course = get_course(course_id)
    if not course:
        raise ApiError(404, "NOT_FOUND", "Course not found")
    if not can_manage_course(user, course):
        raise ApiError(403, "FORBIDDEN", "Not your course")
    content = str(body.get("content") or "").strip()
    if not content:
        raise ApiError(400, "VALIDATION_ERROR", "content is required", "content")
    ann = {
        "id": uid(),
        "course_id": course_id,
        "posted_by": user["id"],
        "content": content,
        "created_at": now_iso(),
    }
    store.table("announcements").append(ann)
    store.save()
    enrolled = [e.get("user_id") for e in store.table("enrollments") if e.get("course_id") == course_id]
    await notify_users(enrolled, f"Announcement: {course.get('title')}", content)
    return ann


# ---------------------------------------------------------------------------
# Certificates
# ---------------------------------------------------------------------------

@app.get("/api/v1/certificates/me")
async def my_certificates(user: dict = Depends(get_current_user)):
    result = []
    for cert in store.table("certificates"):
        if cert.get("user_id") != user["id"]:
            continue
        course = get_course(cert.get("course_id"))
        result.append({**cert, "course_title": (course or {}).get("title") or "Course"})
    return result


def _latin(text: str) -> str:
    return str(text or "").encode("latin-1", "replace").decode("latin-1")


def build_certificate_pdf(student_name: str, course_title: str, issued_at: str) -> bytes:
    pdf = FPDF(orientation="L", unit="pt", format="A4")
    pdf.set_auto_page_break(False)
    pdf.add_page()

    def centered(text: str, y: float, size: int, style: str = "", color: tuple = (20, 20, 30)) -> None:
        pdf.set_font("Helvetica", style, size)
        pdf.set_text_color(*color)
        value = _latin(text)
        pdf.text((pdf.w - pdf.get_string_width(value)) / 2, y, value)

    pdf.set_draw_color(59, 130, 246)
    pdf.set_line_width(4)
    pdf.rect(24, 24, pdf.w - 48, pdf.h - 48)

    centered("VERTEXLEARN AI", 110, 26, "B", (28, 79, 217))
    centered("Certificate of Completion", 160, 22, "B", (25, 25, 38))
    centered("This certifies that", 225, 14)
    centered(student_name, 275, 28, "B", (25, 25, 38))
    centered("has successfully completed the course", 320, 14)
    centered(course_title, 365, 20, "B", (25, 25, 38))
    issued = str(issued_at or "")[:10]
    centered(f"Issued on {issued}", 490, 12)
    return bytes(pdf.output())


@app.get("/api/v1/certificates/{certificate_id}/download")
async def download_certificate(certificate_id: str, user: dict = Depends(get_current_user)):
    cert = next((c for c in store.table("certificates") if c.get("id") == certificate_id), None)
    if not cert:
        raise ApiError(404, "NOT_FOUND", "Certificate not found")
    if cert.get("user_id") != user["id"] and ROLE_SUPER_ADMIN not in (user.get("roles") or []):
        raise ApiError(403, "FORBIDDEN", "Not your certificate")
    student = (await fetch_users([cert.get("user_id")])).get(cert.get("user_id")) or {}
    course = get_course(cert.get("course_id")) or {}
    pdf_bytes = build_certificate_pdf(
        student.get("full_name") or "Student", course.get("title") or "Course", cert.get("issued_at")
    )
    filename = f"certificate-{certificate_id[:8]}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# Super Admin course approvals
# ---------------------------------------------------------------------------

@app.get("/api/v1/admin/courses/pending")
async def pending_courses(_admin: dict = Depends(require_roles(ROLE_SUPER_ADMIN))):
    pending = [c for c in store.table("courses") if c.get("status") == "pending"]
    users = await _users_for(pending)
    return [_summary(c, users) for c in pending]


@app.get("/api/v1/admin/courses")
async def admin_all_courses(_admin: dict = Depends(require_roles(ROLE_SUPER_ADMIN))):
    courses = list(store.table("courses"))
    users = await _users_for(courses)
    return [_summary(c, users) for c in courses]


# ---------------------------------------------------------------------------
# Internal endpoints (service to service only)
# ---------------------------------------------------------------------------

@app.get("/internal/stats", dependencies=[Depends(require_internal)])
async def internal_stats():
    courses = store.table("courses")
    enrollments = store.table("enrollments")
    completed = sum(1 for e in enrollments if float(e.get("progress_percent") or 0) >= 100)
    revenue = sum(
        float(p.get("amount") or 0) for p in store.table("payments") if p.get("status") == "success"
    )
    return {
        "courses": len(courses),
        "approved_courses": sum(1 for c in courses if c.get("status") == "approved"),
        "pending_courses": sum(1 for c in courses if c.get("status") == "pending"),
        "enrollments": len(enrollments),
        "completion_rate": round(completed / len(enrollments) * 10000) / 100 if enrollments else 0,
        "revenue": int(revenue) if float(revenue).is_integer() else revenue,
        "certificates_issued": len(store.table("certificates")),
    }


@app.get("/internal/courses", dependencies=[Depends(require_internal)])
async def internal_courses():
    courses = store.table("courses")
    users = await _users_for(courses)
    return [_summary(c, users) for c in courses]


@app.post("/internal/courses/titles", dependencies=[Depends(require_internal)])
async def internal_course_titles(body: dict = Body(default={})):
    ids = set(body.get("ids") or [])
    return [{"id": c.get("id"), "title": c.get("title")} for c in store.table("courses") if c.get("id") in ids]


@app.get("/internal/courses/{course_id}", dependencies=[Depends(require_internal)])
async def internal_course_detail(course_id: str):
    course = get_course(course_id)
    if not course:
        raise ApiError(404, "NOT_FOUND", "Course not found")
    users = await _users_for([course])
    return _detail(course, users)


@app.get("/internal/modules/{module_id}", dependencies=[Depends(require_internal)])
async def internal_module(module_id: str):
    module = get_module(module_id)
    if not module:
        raise ApiError(404, "NOT_FOUND", "Module not found")
    course = get_course(module.get("course_id"))
    lectures = sorted(
        (l for l in store.table("lectures") if l.get("module_id") == module_id),
        key=lambda l: int(l.get("order_index") or 0),
    )
    return {**module, "course": course, "lectures": lectures}


@app.get("/internal/lectures/{lecture_id}", dependencies=[Depends(require_internal)])
async def internal_lecture(lecture_id: str):
    lecture = get_lecture(lecture_id)
    if not lecture:
        raise ApiError(404, "NOT_FOUND", "Lecture not found")
    module = get_module(lecture.get("module_id"))
    course = get_course(module.get("course_id")) if module else None
    return {**lecture, "module": module, "course": course, "course_id": (course or {}).get("id")}


@app.get("/internal/users/{user_id}/enrollments", dependencies=[Depends(require_internal)])
async def internal_user_enrollments(user_id: str):
    return [e for e in store.table("enrollments") if e.get("user_id") == user_id]


@app.get("/internal/courses/{course_id}/enrollments", dependencies=[Depends(require_internal)])
async def internal_course_enrollments(course_id: str):
    return [e for e in store.table("enrollments") if e.get("course_id") == course_id]


@app.get("/internal/enrollments/check", dependencies=[Depends(require_internal)])
async def internal_enrollment_check(user_id: str, course_id: str):
    enrolled = any(
        e.get("user_id") == user_id and e.get("course_id") == course_id for e in store.table("enrollments")
    )
    return {"enrolled": enrolled}
