"""Build one Excel workbook per microservice from dummy seed data.

Usage:
  python services/seed_workbooks.py                        rebuild all workbooks from seed_data.json
  python services/seed_workbooks.py --from-legacy PATH     rebuild seed_data.json from the old db.json, then workbooks
"""
import argparse
import json
import sys
from pathlib import Path

SERVICES_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SERVICES_DIR))

from shared import seed as seed_module  # noqa: E402
from shared.seed import SEED_FILE  # noqa: E402
from shared.xlsx_store import XlsxStore  # noqa: E402

SERVICE_TABLES = {
    "auth-service": ["users", "refresh_tokens", "audit_logs"],
    "course-service": [
        "courses", "modules", "lectures", "enrollments", "lecture_progress", "notes", "bookmarks",
        "announcements", "course_approvals", "payments", "certificates", "audit_logs",
    ],
    "assessment-service": [
        "assignments", "assignment_submissions", "quizzes", "quiz_questions", "quiz_options",
        "quiz_attempts", "quiz_answers",
    ],
    "ai-service": ["ai_chat_sessions", "ai_chat_messages", "study_plans", "flashcards"],
    "engagement-service": [
        "badges", "user_badges", "streaks", "notifications", "discussion_threads", "discussion_posts",
    ],
}

LEGACY_USER_IDS = {"u-student-1", "u-student-2", "u-instructor-1", "u-admin-1"}


def from_legacy(path: Path) -> None:
    raw = json.loads(path.read_text(encoding="utf-8"))
    users = []
    for user in raw.get("users", []):
        if user.get("id") not in LEGACY_USER_IDS:
            continue
        user = dict(user)
        user["roles"] = ["super_admin" if r == "admin" else r for r in user.get("roles", [])]
        users.append(user)
    keep = {u["id"] for u in users}

    clean: dict = {}
    for table, rows in raw.items():
        if not isinstance(rows, list):
            continue
        if table in {"refresh_tokens", "audit_logs", "recommendations"}:
            clean[table] = []
        elif table == "users":
            clean[table] = users
        elif table in {"notifications", "streaks", "enrollments", "user_badges", "ai_chat_sessions", "study_plans"}:
            clean[table] = [r for r in rows if r.get("user_id") in keep]
        elif table == "payments":
            clean[table] = rows
        else:
            clean[table] = rows
    SEED_FILE.write_text(json.dumps(clean, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {SEED_FILE.relative_to(SERVICES_DIR.parent)}")
    print({k: len(v) for k, v in clean.items() if v})


def build_workbooks() -> None:
    seed_module._read_seed.cache_clear()
    for service, tables in SERVICE_TABLES.items():
        store = XlsxStore(SERVICES_DIR / service, f"{service}.xlsx", tables)
        store.reset()
        counts = {t: len(store.table(t)) for t in tables if store.table(t)}
        print(f"{service}: {store.path.relative_to(SERVICES_DIR.parent)} -> {counts}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--from-legacy", help="path to the old backend/data/db.json")
    args = parser.parse_args()
    if args.from_legacy:
        from_legacy(Path(args.from_legacy))
    build_workbooks()


if __name__ == "__main__":
    main()
