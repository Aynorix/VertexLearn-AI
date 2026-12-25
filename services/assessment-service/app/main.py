"""Assessment service: assignments, submissions, quizzes, attempts and grading."""
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Body, Depends, FastAPI, Request

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from shared.auth import get_current_user, require_internal, require_roles  # noqa: E402
from shared.clients import award_badge, fetch_users, notify_user, notify_users, svc_get, touch_streak  # noqa: E402
from shared.config import COURSE_SERVICE_URL, ROLE_INSTRUCTOR, ROLE_STUDENT, ROLE_SUPER_ADMIN  # noqa: E402
from shared.db import close_pool  # noqa: E402
from shared.errors import ApiError, install_error_handlers  # noqa: E402
from shared.logging import add_metrics_endpoint, get_logger, log_request_middleware, setup_logging  # noqa: E402
from shared.redis import cache_delete, cache_get, cache_set  # noqa: E402
from shared.util import now_iso, uid  # noqa: E402

from .store import store  # noqa: E402

setup_logging("assessment-service")
logger = get_logger("assessment-service")


@asynccontextmanager
async def assessment_lifespan(app: FastAPI):
    yield
    close_pool()


app = FastAPI(title="VertexLearn Assessment Service", version="1.0.0", lifespan=assessment_lifespan)
install_error_handlers(app)
add_metrics_endpoint(app)


@app.middleware("http")
async def logging_middleware(request: Request, call_next):
    return await log_request_middleware(request, call_next, logger)

QUESTION_TYPES = ("mcq", "multi_select", "short_answer")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def is_manager(user: dict, course: dict | None) -> bool:
    if not course:
        return False
    roles = user.get("roles") or []
    return ROLE_SUPER_ADMIN in roles or (
        ROLE_INSTRUCTOR in roles and course.get("instructor_id") == user.get("id")
    )


async def course_detail(course_id: str) -> dict:
    return await svc_get(COURSE_SERVICE_URL, f"/internal/courses/{course_id}")


async def module_detail(module_id: str) -> dict:
    return await svc_get(COURSE_SERVICE_URL, f"/internal/modules/{module_id}")


async def is_enrolled(user_id: str, course_id: str) -> bool:
    result = await svc_get(
        COURSE_SERVICE_URL, "/internal/enrollments/check", params={"user_id": user_id, "course_id": course_id}
    )
    return bool((result or {}).get("enrolled"))


def get_quiz(quiz_id: str) -> dict | None:
    return next((q for q in store.table("quizzes") if q.get("id") == quiz_id), None)


def quiz_detail(quiz: dict, include_answers: bool) -> dict:
    questions = sorted(
        (q for q in store.table("quiz_questions") if q.get("quiz_id") == quiz.get("id")),
        key=lambda q: int(q.get("order_index") or 0),
    )
    output = []
    for question in questions:
        options = []
        for option in store.table("quiz_options"):
            if option.get("question_id") != question.get("id"):
                continue
            row = {"id": option.get("id"), "option_text": option.get("option_text")}
            if include_answers:
                row["is_correct"] = option.get("is_correct") is True
            options.append(row)
        output.append(
            {
                "id": question.get("id"),
                "quiz_id": question.get("quiz_id"),
                "question_text": question.get("question_text"),
                "question_type": question.get("question_type"),
                "order_index": question.get("order_index"),
                "options": options,
            }
        )
    return {**quiz, "questions": output}


def create_quiz_record(
    *,
    module_id: str,
    course_id: str,
    title: str,
    questions: list[dict],
    is_ai_generated: bool = False,
    generated_from_lecture_id: str | None = None,
) -> dict:
    quiz = {
        "id": uid(),
        "module_id": module_id,
        "course_id": course_id,
        "title": title,
        "is_ai_generated": bool(is_ai_generated),
        "generated_from_lecture_id": generated_from_lecture_id,
        "status": "draft",
        "created_at": now_iso(),
    }
    store.table("quizzes").append(quiz)
    for idx, question in enumerate(questions):
        qid = uid()
        qtype = question.get("question_type") if question.get("question_type") in QUESTION_TYPES else "mcq"
        order = question.get("order_index")
        store.table("quiz_questions").append(
            {
                "id": qid,
                "quiz_id": quiz["id"],
                "question_text": question.get("question_text") or f"Question {idx + 1}",
                "question_type": qtype,
                "order_index": idx if order is None else int(order),
            }
        )
        for option in question.get("options") or []:
            store.table("quiz_options").append(
                {
                    "id": uid(),
                    "question_id": qid,
                    "option_text": option.get("option_text") or option.get("text") or "",
                    "is_correct": bool(option.get("is_correct")),
                }
            )
    return quiz


def _quiz_stats_for_course(course_id: str) -> dict:
    quiz_ids = {q.get("id") for q in store.table("quizzes") if q.get("course_id") == course_id}
    attempts = [
        a
        for a in store.table("quiz_attempts")
        if a.get("quiz_id") in quiz_ids and a.get("submitted_at")
    ]
    avg = (
        round(sum(float(a.get("score") or 0) for a in attempts) / len(attempts) * 100) / 100
        if attempts
        else None
    )
    return {"quiz_attempts": len(attempts), "avg_quiz_score": avg}


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------

@app.get("/health")
async def health():
    return {"status": "ok", "service": "assessment-service"}


@app.get("/ready")
async def ready():
    return {"status": "ready", "service": "assessment-service"}


# ---------------------------------------------------------------------------
# Assignments
# ---------------------------------------------------------------------------

@app.get("/api/v1/courses/{course_id}/assignments")
async def list_assignments(course_id: str, user: dict = Depends(get_current_user)):
    result = []
    for assignment in store.table("assignments"):
        if assignment.get("course_id") != course_id:
            continue
        submission = next(
            (
                s
                for s in store.table("assignment_submissions")
                if s.get("assignment_id") == assignment.get("id") and s.get("user_id") == user["id"]
            ),
            None,
        )
        result.append(
            {
                **assignment,
                "my_submission": submission,
                "submissions_count": sum(
                    1
                    for s in store.table("assignment_submissions")
                    if s.get("assignment_id") == assignment.get("id")
                ),
            }
        )
    return result


@app.post("/api/v1/assignments", status_code=201)
async def create_assignment(
    body: dict = Body(default={}),
    user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN)),
):
    course = await course_detail(str(body.get("course_id") or ""))
    if not is_manager(user, course):
        raise ApiError(403, "FORBIDDEN", "Not your course")
    title = str(body.get("title") or "").strip()
    if not title:
        raise ApiError(400, "VALIDATION_ERROR", "title is required", "title")
    assignment = {
        "id": uid(),
        "course_id": course["id"],
        "title": title,
        "instructions": body.get("instructions") or "",
        "rubric": body.get("rubric") or {},
        "due_date": body.get("due_date") or None,
        "created_at": now_iso(),
    }
    store.table("assignments").append(assignment)
    store.save()
    return assignment


@app.post("/api/v1/assignments/{assignment_id}/submit", status_code=201)
async def submit_assignment(
    assignment_id: str, body: dict = Body(default={}), user: dict = Depends(require_roles(ROLE_STUDENT))
):
    assignment = next((a for a in store.table("assignments") if a.get("id") == assignment_id), None)
    if not assignment:
        raise ApiError(404, "NOT_FOUND", "Assignment not found")
    if not await is_enrolled(user["id"], assignment["course_id"]):
        raise ApiError(403, "NOT_ENROLLED", "Enroll in the course first")
    content = str(body.get("content") or "")
    file_url = body.get("file_url")
    if not content.strip() and not file_url:
        raise ApiError(400, "VALIDATION_ERROR", "Submit text content or a file URL", "content")
    submission = next(
        (
            s
            for s in store.table("assignment_submissions")
            if s.get("assignment_id") == assignment_id and s.get("user_id") == user["id"]
        ),
        None,
    )
    if submission:
        submission["content"] = content
        submission["file_url"] = file_url or None
        submission["submitted_at"] = now_iso()
    else:
        submission = {
            "id": uid(),
            "assignment_id": assignment_id,
            "user_id": user["id"],
            "content": content,
            "file_url": file_url or None,
            "submitted_at": now_iso(),
            "grade": None,
            "feedback": None,
        }
        store.table("assignment_submissions").append(submission)
    store.save()
    await touch_streak(user["id"])
    return submission


@app.get("/api/v1/assignments/{assignment_id}/submissions")
async def list_submissions(assignment_id: str, user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN))):
    assignment = next((a for a in store.table("assignments") if a.get("id") == assignment_id), None)
    if not assignment:
        raise ApiError(404, "NOT_FOUND", "Assignment not found")
    course = await course_detail(assignment["course_id"])
    if not is_manager(user, course):
        raise ApiError(403, "FORBIDDEN", "Not your course")
    subs = [s for s in store.table("assignment_submissions") if s.get("assignment_id") == assignment_id]
    users = await fetch_users([s.get("user_id") for s in subs])
    return [
        {**s, "student_name": (users.get(s.get("user_id")) or {}).get("full_name") or "Student"}
        for s in subs
    ]


@app.put("/api/v1/submissions/{submission_id}/grade")
async def grade_submission(
    submission_id: str, body: dict = Body(default={}), user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN))
):
    submission = next((s for s in store.table("assignment_submissions") if s.get("id") == submission_id), None)
    if not submission:
        raise ApiError(404, "NOT_FOUND", "Submission not found")
    assignment = next((a for a in store.table("assignments") if a.get("id") == submission.get("assignment_id")), None)
    course = await course_detail(assignment["course_id"]) if assignment else None
    if not is_manager(user, course):
        raise ApiError(403, "FORBIDDEN", "Not your course")
    try:
        grade = float(body.get("grade"))
        if grade != grade:  # NaN
            raise ValueError
    except (TypeError, ValueError):
        raise ApiError(400, "VALIDATION_ERROR", "grade must be a number", "grade")
    submission["grade"] = int(grade) if grade.is_integer() else grade
    submission["feedback"] = body.get("feedback") or ""
    store.save()
    await notify_user(
        submission["user_id"],
        "Assignment graded",
        f'Your submission for "{(assignment or {}).get("title")}" received {submission["grade"]}.',
    )
    return submission


# ---------------------------------------------------------------------------
# Quizzes
# ---------------------------------------------------------------------------

@app.get("/api/v1/courses/{course_id}/quizzes")
async def list_quizzes(course_id: str, user: dict = Depends(get_current_user)):
    cache_key = f"quizzes:{course_id}:{user['id']}"
    try:
        cached = cache_get(cache_key)
        if cached:
            import json
            return json.loads(cached)
    except Exception:
        pass
    course = await course_detail(course_id)
    manager = is_manager(user, course)
    result = []
    for quiz in store.table("quizzes"):
        if quiz.get("course_id") != course_id:
            continue
        if not manager and quiz.get("status") != "published":
            continue
        mine = [
            a
            for a in store.table("quiz_attempts")
            if a.get("quiz_id") == quiz.get("id") and a.get("user_id") == user["id"] and a.get("submitted_at")
        ]
        result.append(
            {
                **quiz,
                "questions_count": sum(1 for q in store.table("quiz_questions") if q.get("quiz_id") == quiz.get("id")),
                "attempts_count": sum(
                    1
                    for a in store.table("quiz_attempts")
                    if a.get("quiz_id") == quiz.get("id") and a.get("submitted_at")
                ),
                "my_best_score": max(float(a.get("score") or 0) for a in mine) if mine else None,
            }
        )
    try:
        cache_set(cache_key, __import__("json").dumps(result), ttl=120)
    except Exception:
        pass
    return result


@app.post("/api/v1/quizzes", status_code=201)
async def create_quiz(
    body: dict = Body(default={}),
    user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN)),
):
    module_id = str(body.get("module_id") or "")
    title = str(body.get("title") or "").strip()
    questions = body.get("questions")
    module = await module_detail(module_id)
    course = module.get("course") or {}
    if not is_manager(user, course):
        raise ApiError(403, "FORBIDDEN", "Not your course")
    if not title:
        raise ApiError(400, "VALIDATION_ERROR", "title is required", "title")
    if not isinstance(questions, list) or not questions:
        raise ApiError(400, "VALIDATION_ERROR", "questions are required", "questions")
    quiz = create_quiz_record(module_id=module_id, course_id=course["id"], title=title, questions=questions)
    store.save()
    try:
        cache_delete(f"quizzes:{course['id']}:*")
    except Exception:
        pass
    return quiz_detail(quiz, True)


@app.put("/api/v1/quizzes/{quiz_id}/publish")
async def publish_quiz(quiz_id: str, user: dict = Depends(require_roles(ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN))):
    quiz = get_quiz(quiz_id)
    if not quiz:
        raise ApiError(404, "NOT_FOUND", "Quiz not found")
    course = await course_detail(quiz["course_id"])
    if not is_manager(user, course):
        raise ApiError(403, "FORBIDDEN", "Not your course")
    quiz["status"] = "published"
    store.save()
    try:
        cache_delete(f"quizzes:{quiz['course_id']}:*")
    except Exception:
        pass
    enrollments = await svc_get(COURSE_SERVICE_URL, f"/internal/courses/{course['id']}/enrollments")
    user_ids = [e.get("user_id") for e in (enrollments or [])]
    await notify_users(user_ids, "New quiz available", f'"{quiz.get("title")}" is now live in {course.get("title")}.')
    return quiz_detail(quiz, True)


@app.get("/api/v1/quizzes/{quiz_id}")
async def get_quiz_detail(quiz_id: str, user: dict = Depends(get_current_user)):
    quiz = get_quiz(quiz_id)
    if not quiz:
        raise ApiError(404, "NOT_FOUND", "Quiz not found")
    course = await course_detail(quiz["course_id"])
    manager = is_manager(user, course)
    if quiz.get("status") != "published" and not manager:
        raise ApiError(404, "NOT_FOUND", "Quiz not found")
    return quiz_detail(quiz, manager)


@app.post("/api/v1/quizzes/{quiz_id}/attempt", status_code=201)
async def start_attempt(quiz_id: str, user: dict = Depends(require_roles(ROLE_STUDENT))):
    quiz = get_quiz(quiz_id)
    if not quiz:
        raise ApiError(404, "NOT_FOUND", "Quiz not found")
    if quiz.get("status") != "published":
        raise ApiError(400, "QUIZ_NOT_PUBLISHED", "This quiz is not published yet")
    if not await is_enrolled(user["id"], quiz["course_id"]):
        raise ApiError(403, "NOT_ENROLLED", "Enroll in the course first")
    attempt = {
        "id": uid(),
        "quiz_id": quiz_id,
        "user_id": user["id"],
        "score": None,
        "started_at": now_iso(),
        "submitted_at": None,
    }
    store.table("quiz_attempts").append(attempt)
    store.save()
    await touch_streak(user["id"])
    sanitized = quiz_detail(quiz, False)
    return {
        "attempt_id": attempt["id"],
        "quiz": {"id": sanitized["id"], "title": sanitized["title"], "module_id": sanitized["module_id"]},
        "questions": sanitized["questions"],
    }


@app.post("/api/v1/attempts/{attempt_id}/submit")
async def submit_attempt(
    attempt_id: str, body: dict = Body(default={}), user: dict = Depends(require_roles(ROLE_STUDENT))
):
    attempt = next((a for a in store.table("quiz_attempts") if a.get("id") == attempt_id), None)
    if not attempt:
        raise ApiError(404, "NOT_FOUND", "Attempt not found")
    if attempt.get("user_id") != user["id"]:
        raise ApiError(403, "FORBIDDEN", "This attempt is not yours")
    if attempt.get("submitted_at"):
        raise ApiError(400, "ALREADY_SUBMITTED", "This attempt was already submitted")

    answers = body.get("answers") if isinstance(body.get("answers"), list) else []
    questions = sorted(
        (q for q in store.table("quiz_questions") if q.get("quiz_id") == attempt["quiz_id"]),
        key=lambda q: int(q.get("order_index") or 0),
    )
    objective_total = 0
    objective_correct = 0
    pending = 0
    results = []
    for question in questions:
        answer = next((a for a in answers if a.get("question_id") == question.get("id")), {}) or {}
        options = [o for o in store.table("quiz_options") if o.get("question_id") == question.get("id")]
        correct_ids = [o["id"] for o in options if o.get("is_correct") is True]
        is_correct = None
        qtype = question.get("question_type")
        if qtype == "short_answer":
            if str(answer.get("text_answer") or "").strip():
                pending += 1
            else:
                objective_total += 1
                is_correct = False
        else:
            objective_total += 1
            selected = answer.get("selected_option_ids") if isinstance(answer.get("selected_option_ids"), list) else []
            if qtype == "mcq":
                is_correct = len(selected) == 1 and len(correct_ids) == 1 and selected[0] == correct_ids[0]
            else:
                is_correct = bool(correct_ids) and set(selected) == set(correct_ids)
            if is_correct:
                objective_correct += 1
        store.table("quiz_answers").append(
            {
                "id": uid(),
                "attempt_id": attempt["id"],
                "question_id": question.get("id"),
                "selected_option_ids": answer.get("selected_option_ids") or [],
                "text_answer": answer.get("text_answer") or None,
                "is_correct": is_correct,
            }
        )
        results.append(
            {
                "question_id": question.get("id"),
                "is_correct": is_correct,
                "correct_option_ids": correct_ids,
                "explanation_pending": qtype == "short_answer",
            }
        )

    score = round(objective_correct / objective_total * 10000) / 100 if objective_total > 0 else 0
    attempt["score"] = score
    attempt["submitted_at"] = now_iso()
    store.save()

    if score >= 90:
        await award_badge(user["id"], 2)
    await touch_streak(user["id"])
    return {
        "attempt_id": attempt["id"],
        "score": score,
        "correct": objective_correct,
        "total": objective_total,
        "pending_review": pending,
        "results": results,
    }


@app.get("/api/v1/quizzes/{quiz_id}/attempts")
async def list_attempts(quiz_id: str, user: dict = Depends(get_current_user)):
    quiz = get_quiz(quiz_id)
    if not quiz:
        raise ApiError(404, "NOT_FOUND", "Quiz not found")
    course = await course_detail(quiz["course_id"])
    attempts = [a for a in store.table("quiz_attempts") if a.get("quiz_id") == quiz_id]
    if is_manager(user, course):
        users = await fetch_users([a.get("user_id") for a in attempts])
        return [
            {**a, "student_name": (users.get(a.get("user_id")) or {}).get("full_name") or "Student"}
            for a in attempts
        ]
    return [a for a in attempts if a.get("user_id") == user["id"]]


# ---------------------------------------------------------------------------
# Internal endpoints (service to service only)
# ---------------------------------------------------------------------------

@app.get("/internal/courses/{course_id}/quiz-stats", dependencies=[Depends(require_internal)])
async def internal_quiz_stats(course_id: str):
    return _quiz_stats_for_course(course_id)


@app.get("/internal/courses/{course_id}/quiz-attempts", dependencies=[Depends(require_internal)])
async def internal_quiz_attempts(course_id: str):
    quiz_ids = {q.get("id") for q in store.table("quizzes") if q.get("course_id") == course_id}
    return [
        a
        for a in store.table("quiz_attempts")
        if a.get("quiz_id") in quiz_ids and a.get("submitted_at")
    ]


@app.get("/internal/users/{user_id}/courses/{course_id}/quiz-stats", dependencies=[Depends(require_internal)])
async def internal_user_quiz_stats(user_id: str, course_id: str):
    quiz_ids = {q.get("id") for q in store.table("quizzes") if q.get("course_id") == course_id}
    attempts = [
        a
        for a in store.table("quiz_attempts")
        if a.get("user_id") == user_id and a.get("quiz_id") in quiz_ids and a.get("submitted_at")
    ]
    scores = [float(a.get("score") or 0) for a in attempts]
    return {
        "attempts": len(attempts),
        "avg_score": round(sum(scores) / len(scores)) if scores else None,
    }


@app.get("/internal/stats", dependencies=[Depends(require_internal)])
async def internal_stats():
    attempts = [a for a in store.table("quiz_attempts") if a.get("submitted_at")]
    avg = (
        round(sum(float(a.get("score") or 0) for a in attempts) / len(attempts) * 100) / 100
        if attempts
        else 0
    )
    return {"quiz_attempts": len(attempts), "avg_quiz_score": avg}


@app.post("/internal/quizzes", status_code=201, dependencies=[Depends(require_internal)])
async def internal_create_quiz(body: dict = Body(default={})):
    quiz = create_quiz_record(
        module_id=str(body.get("module_id") or ""),
        course_id=str(body.get("course_id") or ""),
        title=str(body.get("title") or "AI Quiz"),
        questions=body.get("questions") or [],
        is_ai_generated=bool(body.get("is_ai_generated")),
        generated_from_lecture_id=body.get("generated_from_lecture_id"),
    )
    store.save()
    return quiz_detail(quiz, True)
