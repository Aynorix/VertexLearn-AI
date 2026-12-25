from pathlib import Path

from shared.store_factory import get_store

SERVICE_DIR = Path(__file__).resolve().parents[1]
TABLES = [
    "assignments",
    "assignment_submissions",
    "quizzes",
    "quiz_questions",
    "quiz_options",
    "quiz_attempts",
    "quiz_answers",
]

store = get_store(SERVICE_DIR, "assessment-service.xlsx", TABLES)