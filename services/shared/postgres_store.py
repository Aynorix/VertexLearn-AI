"""Postgres-backed data store that mirrors XlsxStore's flat table model.

Each table is stored as a JSON array of row objects in a single jsonb column,
so the app's data model (dicts with arbitrary keys) is preserved while living
in Neon Postgres. Runtime uses the pooled connection. Schema creation and
seeding should use DATABASE_URL_UNPOOLED (see scripts/setup_neon_store.py),
per Neon's pooled-vs-direct guidance.
"""
import copy
import json
import os
import threading
from pathlib import Path

from dotenv import load_dotenv
from psycopg2 import pool
from psycopg2.extras import Json

from .seed import load_seed

ROOT = Path(__file__).resolve().parents[2]
DDL = """
CREATE TABLE IF NOT EXISTS kv_store (
  table_name text PRIMARY KEY,
  rows jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
"""


class PostgresStore:
    backend = "postgres"

    def __init__(self, service_dir, filename, tables):
        self.service_dir = Path(service_dir)
        self.filename = filename
        self.tables = list(tables)
        self.path = None  # not an Excel workbook
        self.lock = threading.RLock()
        load_dotenv(ROOT / ".env")
        dsn = os.getenv("DATABASE_URL") or os.getenv("DATABASE_URL_UNPOOLED")
        if not dsn:
            raise RuntimeError("DATABASE_URL is not set")
        self._pool = pool.ThreadedConnectionPool(2, 10, dsn, connect_timeout=5)
        self.data: dict[str, list[dict]] = {t: [] for t in self.tables}
        self._init_db()

    def _conn(self):
        return self._pool.getconn()

    def _put(self, conn):
        self._pool.putconn(conn)

    def _init_db(self):
        with self.lock:
            conn = self._conn()
            try:
                with conn.cursor() as cur:
                    cur.execute(DDL)
                conn.commit()
                with conn.cursor() as cur:
                    cur.execute("SELECT table_name, rows FROM kv_store")
                    for table_name, rows in cur.fetchall():
                        self.data[table_name] = (
                            json.loads(rows) if isinstance(rows, str) else (rows or [])
                        )
                seed = load_seed()
                changed = False
                for t in self.tables:
                    if not self.data.get(t):
                        self.data[t] = copy.deepcopy(seed.get(t, []))
                        changed = True
                if changed:
                    self._save_locked()
                conn.commit()
            finally:
                self._put(conn)

    def table(self, name: str) -> list[dict]:
        return self.data.setdefault(name, [])

    def save(self) -> None:
        with self.lock:
            self._save_locked()

    def create_relational_user(self, user: dict) -> None:
        """Mirror an auth user into the normalized public.users table."""
        role = (user.get("roles") or [None])[0]
        username = f"{user['email'].split('@', 1)[0]}_{user['id'].replace('-', '')[:8]}"
        conn = self._conn()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """INSERT INTO public.users
                       (role_id, email, username, full_name, password_hash, is_active, email_verified)
                       SELECT id, %s, %s, %s, %s, %s, false
                       FROM public.roles WHERE name = %s""",
                    (user["email"], username, user["full_name"], user["password_hash"],
                     user.get("is_active") is not False, role),
                )
                if cur.rowcount != 1:
                    raise RuntimeError(f"No matching database role exists for {role!r}")
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            self._put(conn)

    def update_relational_user_active(self, email: str, is_active: bool) -> None:
        conn = self._conn()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE public.users SET is_active = %s, updated_at = now() WHERE lower(email) = lower(%s)",
                    (is_active, email),
                )
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            self._put(conn)

    def delete_relational_user(self, email: str) -> None:
        conn = self._conn()
        try:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM public.users WHERE lower(email) = lower(%s)", (email,))
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            self._put(conn)

    def _save_locked(self) -> None:
        conn = self._conn()
        try:
            with conn.cursor() as cur:
                for t in self.tables:
                    cur.execute("DELETE FROM kv_store WHERE table_name = %s", (t,))
                    cur.execute(
                        "INSERT INTO kv_store (table_name, rows) VALUES (%s, %s)",
                        (t, Json(self.data.get(t, []))),
                    )
            conn.commit()
        except Exception:
            conn.rollback()
            raise

    def reset(self) -> None:
        with self.lock:
            seed = load_seed()
            self.data = {t: copy.deepcopy(seed.get(t, [])) for t in self.tables}
            self._save_locked()
