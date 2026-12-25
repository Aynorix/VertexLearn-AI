from pathlib import Path

from shared.store_factory import get_store

SERVICE_DIR = Path(__file__).resolve().parents[1]
TABLES = [
    "courses",
    "modules",
    "lectures",
    "enrollments",
    "lecture_progress",
    "notes",
    "bookmarks",
    "announcements",
    "course_approvals",
    "payments",
    "certificates",
    "audit_logs",
]

store = get_store(SERVICE_DIR, "course-service.xlsx", TABLES)