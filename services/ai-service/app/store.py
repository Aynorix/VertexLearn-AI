from pathlib import Path

from shared.store_factory import get_store

SERVICE_DIR = Path(__file__).resolve().parents[1]
TABLES = ["ai_chat_sessions", "ai_chat_messages", "study_plans", "flashcards"]

store = get_store(SERVICE_DIR, "ai-service.xlsx", TABLES)