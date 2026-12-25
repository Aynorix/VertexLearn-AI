"""Select the app's data store: Neon Postgres by default, Excel on fallback."""
import os
from pathlib import Path

from dotenv import load_dotenv

from .postgres_store import PostgresStore
from .xlsx_store import XlsxStore

ROOT = Path(__file__).resolve().parents[2]


def get_store(service_dir, filename, tables):
    load_dotenv(ROOT / ".env")
    if os.getenv("DATA_STORE", "postgres").lower() == "xlsx":
        return XlsxStore(Path(service_dir), filename, tables)
    try:
        return PostgresStore(service_dir, filename, tables)
    except Exception as exc:  # noqa: BLE001
        print(f"[store] Postgres unavailable ({exc!r}); falling back to Excel", flush=True)
        return XlsxStore(Path(service_dir), filename, tables)