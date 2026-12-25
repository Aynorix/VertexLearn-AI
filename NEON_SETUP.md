# Neon PostgreSQL + Object Storage Setup

Neon provides the **PostgreSQL database only**. It does **not** provide object storage. For file uploads you still need an S3-compatible bucket (MinIO locally, or Cloudflare R2 / AWS S3 / Backblaze B2 in production).

## 1. Create the Neon database

1. Sign in to https://neon.tech and create a project (e.g. `vertexlearn`).
2. Open the project and copy the **connection string** (use the **pooled** endpoint, `...-pooler...`).
3. It looks like:
   `postgresql://user:pass@ep-xxx-xxx-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require`

## 2. Enable pgvector on Neon

1. Neon dashboard → your project → **Extensions** (or run SQL in the SQL editor).
2. Enable `vector` (pgvector). On Neon this is done via SQL:
   `CREATE EXTENSION IF NOT EXISTS vector;`
3. Neon supports pgvector on newer plans; if it is not listed, enable it there or ask support.

> `gen_random_uuid()` is built-in on Postgres 13+ (Neon uses 14+), so no pgcrypto needed.

## 3. Point the project at Neon

Edit `.env` (and `gateway/.env` if it needs the DB; the gateway does not use the DB):

```
DATABASE_URL=postgresql://user:pass@ep-xxx-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require
```

The code reads `DATABASE_URL` via `services/shared/db.py`. No code change needed.

## 4. Apply the schema

From the project root:

```bash
pip install -r services/requirements.txt
python scripts/setup_neon.py "postgresql://user:pass@ep-xxx-pooler.../neondb?sslmode=require"
```

This runs `infra/docker/postgres/init.sql` (creates tables, pgvector HNSW index, etc.) and is idempotent (`IF NOT EXISTS`).

Alternatively, open the Neon SQL editor and paste the contents of `infra/docker/postgres/init.sql`.

## 5. Object storage (S3-compatible)

Neon is not object storage. Choose one:

- **Local dev:** keep MinIO via `docker compose up -d minio` (endpoint `127.0.0.1:9000`, keys `minioadmin/minioadmin`, bucket `vertexlearn`).
- **Production:** Cloudflare R2, AWS S3, or Backblaze B2. Set in `.env`:
  ```
  MINIO_ENDPOINT=<your-endpoint>      # e.g. s3.us-east-1.amazonaws.com or <account>.r2.cloudflarestorage.com
  MINIO_ACCESS_KEY=<key>
  MINIO_SECRET_KEY=<secret>
  MINIO_BUCKET=vertexlearn
  MINIO_USE_SSL=true
  ```

> Note: object storage (MinIO/S3) is provisioned in Docker Compose and configured, but the current code does not yet upload files to it — it only stores `video_url`/`file_url` strings. Wiring actual uploads/signatures is a separate step.

## 6. Data note

The **live data store is still Excel** (per your earlier instruction). Neon is provisioned and schema-ready for future migration / pgvector embeddings. To move data later, run `npm run seed` to rebuild the workbooks, then migrate rows to Postgres using the schema above.

## Verify

```bash
python scripts/setup_neon.py "<connection string>"
# expect: schema applied successfully
```

Then start the stack (`npm run dev` or `docker compose up -d`). Services read Excel; Neon holds the schema/pgvector target.