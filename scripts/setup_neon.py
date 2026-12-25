"""Apply the VertexLearn schema to Neon PostgreSQL (or any Postgres).

Usage:
    python scripts/setup_neon.py "postgresql://user:pass@host/dbname?sslmode=require"
Or set DATABASE_URL in the environment:
    export DATABASE_URL="postgresql://..."
    python scripts/setup_neon.py

Requires: pip install psycopg2-binary  (already in services/requirements.txt)
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from shared.db import init_schema  # noqa: E402


def main() -> int:
    url = sys.argv[1] if len(sys.argv) > 1 else os.getenv("DATABASE_URL")
    if not url:
        print("ERROR: no DATABASE_URL provided and none set in environment.")
        return 1

    import shared.db as db

    db.DATABASE_URL = url
    print("[neon] applying schema from infra/docker/postgres/init.sql ...")
    init_schema()
    print("[neon] schema applied successfully.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())