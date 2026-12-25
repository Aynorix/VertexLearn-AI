from pathlib import Path

from shared.store_factory import get_store

SERVICE_DIR = Path(__file__).resolve().parents[1]
TABLES = ["badges", "user_badges", "streaks", "notifications", "discussion_threads", "discussion_posts"]

store = get_store(SERVICE_DIR, "engagement-service.xlsx", TABLES)