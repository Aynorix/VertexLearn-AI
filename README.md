# VertexLearn AI

Learning platform with a course-grounded AI tutor, built as microservices.

## Architecture

```
Browser (React + Vite)  http://127.0.0.1:5173
        |
        v
Nginx (TLS, rate limiting) http://127.0.0.1:443
        |
        v
API Gateway (Express)   http://127.0.0.1:4000/api/v1
        |
        +--> auth-service        :8001  FastAPI  login, tokens, roles, users
        +--> course-service      :8002  FastAPI  courses, lectures, enrollment, progress, notes, certificates
        +--> assessment-service  :8003  FastAPI  assignments, quizzes, attempts, grading
        +--> ai-service          :8004  FastAPI  RAG tutor, summaries, quiz drafts, flashcards, study plans
        +--> engagement-service  :8005  FastAPI  notifications, badges, streaks, forum, moderation
        +--> core-service        :3000  Node.js  API aggregation, BullMQ, cache invalidation

Infrastructure:
- PostgreSQL + pgvector  :5432
- Redis                  :6379  (cache, rate limit, job queue)
- MinIO                  :9000  (object storage)
- BullMQ workers         : email, notifications, certificates, streak evaluation
- Celery workers         : transcription, chunk+embed, nightly recommendations
```

## Data (dummy data in Excel)

Each service owns one Excel workbook with one worksheet per table:

| Service | Workbook |
| --- | --- |
| auth-service | `services/auth-service/data/auth-service.xlsx` |
| course-service | `services/course-service/data/course-service.xlsx` |
| assessment-service | `services/assessment-service/data/assessment-service.xlsx` |
| ai-service | `services/ai-service/data/ai-service.xlsx` |
| engagement-service | `services/engagement-service/data/engagement-service.xlsx` |

The workbooks are the live data store for now. You can edit them in Excel, but stop the services before you edit a file. `services/seed_data.json` is the seed source. Rebuild all workbooks with:

```bash
npm run seed
```

PostgreSQL + pgvector is provisioned via Docker Compose and the schema is in `infra/docker/postgres/init.sql`, ready for future migration from Excel.

## Run locally

```bash
./setup.sh          # or: bash setup.sh
npm run dev
```

`./setup.sh` generates Nginx TLS certificates, installs dependencies, and seeds data.

`npm run dev` starts the five FastAPI services, the Node core service, the gateway and the frontend. Open http://127.0.0.1:5173.

`docker compose up -d` starts the full stack with Nginx, Postgres, Redis, MinIO and all workers.

Service health: http://127.0.0.1:4000/health/services
Prometheus metrics: http://127.0.0.1:4000/metrics

## Demo accounts (password: `Demo1234`)

| Role | Email |
| --- | --- |
| Student | student@vertexlearn.ai |
| Instructor | instructor@vertexlearn.ai |
| Super Admin | admin@vertexlearn.ai |

Another student account: ananya@vertexlearn.ai.

## Configuration

Copy `.env.example` to `.env` and to `gateway/.env`. Main values: `JWT_ACCESS_SECRET`, `INTERNAL_API_KEY`, service URLs, `DATABASE_URL`, `REDIS_URL`, `ANTHROPIC_API_KEY`.
