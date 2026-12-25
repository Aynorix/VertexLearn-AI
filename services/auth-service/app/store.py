from pathlib import Path

from shared.store_factory import get_store

SERVICE_DIR = Path(__file__).resolve().parents[1]
TABLES = ["users", "refresh_tokens", "audit_logs"]

store = get_store(SERVICE_DIR, "auth-service.xlsx", TABLES)