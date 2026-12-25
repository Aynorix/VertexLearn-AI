from celery import Celery
import httpx
import os
import asyncio

REDIS_URL = os.getenv("CELERY_BROKER_URL", "redis://redis:6379/0")
AUTH_URL = os.getenv("AUTH_SERVICE_URL", "http://auth-service:8001")
COURSE_URL = os.getenv("COURSE_SERVICE_URL", "http://course-service:8002")
ASSESSMENT_URL = os.getenv("ASSESSMENT_SERVICE_URL", "http://assessment-service:8003")
AI_URL = os.getenv("AI_SERVICE_URL", "http://ai-service:8004")
ENGAGEMENT_URL = os.getenv("ENGAGEMENT_SERVICE_URL", "http://engagement-service:8005")
INTERNAL_KEY = os.getenv("INTERNAL_API_KEY", "vertexlearn-internal-key")

app = Celery("vertexlearn", broker=REDIS_URL, backend=REDIS_URL)
app.conf.task_default_queue = "python-workers"
app.conf.task_acks_late = True
app.conf.task_reject_on_worker_lost = True
app.conf.worker_prefetch_multiplier = 1
app.conf.task_acks_on_failure_or_timeout = False

app.conf.task_routes = {
    "services.workers.python.tasks.transcribe_lecture": {"queue": "transcription"},
    "services.workers.python.tasks.chunk_and_embed": {"queue": "ingestion"},
    "services.workers.python.tasks.nightly_recommendations": {"queue": "recommendations"},
}

async def _internal_post(service_url, path, body):
    async with httpx.AsyncClient(timeout=10.0) as client:
        r = await client.post(
            f"{service_url}{path}",
            headers={"Content-Type": "application/json", "X-Internal-Key": INTERNAL_KEY},
            json=body,
        )
        return r.json() if r.status_code < 400 else None

async def _internal_get(service_url, path):
    async with httpx.AsyncClient(timeout=10.0) as client:
        r = await client.get(
            f"{service_url}{path}",
            headers={"X-Internal-Key": INTERNAL_KEY},
        )
        return r.json() if r.status_code < 400 else None

@app.task(bind=True, max_retries=3, default_retry_delay=60)
def transcribe_lecture(self, lecture_id, file_url):
    """Transcribe lecture video/audio and extract text."""
    try:
        result = asyncio.run(_internal_post(COURSE_URL, f"/internal/lectures/{lecture_id}/transcribe", {
            "lecture_id": lecture_id,
            "file_url": file_url,
        }))
        return {"lecture_id": lecture_id, "status": "transcribed", "result": result}
    except Exception as exc:
        raise self.retry(exc=exc)

@app.task(bind=True, max_retries=3, default_retry_delay=60)
def chunk_and_embed(self, lecture_id, transcript):
    """Chunk lecture transcript and generate embeddings."""
    try:
        result = asyncio.run(_internal_post(AI_URL, "/internal/ingest", {
            "lecture_id": lecture_id,
            "transcript": transcript,
        }))
        return {"lecture_id": lecture_id, "status": "embedded", "result": result}
    except Exception as exc:
        raise self.retry(exc=exc)

@app.task(bind=True, max_retries=3, default_retry_delay=3600)
def nightly_recommendations(self):
    """Generate nightly recommendation scores for all users."""
    try:
        result = asyncio.run(_internal_post(AI_URL, "/internal/recommendations/nightly", {}))
        return {"status": "completed", "result": result}
    except Exception as exc:
        raise self.retry(exc=exc)

@app.task
def evaluate_streak(user_id):
    """Evaluate and update user streak."""
    try:
        result = asyncio.run(_internal_post(ENGAGEMENT_URL, "/internal/streak/touch", {"user_id": user_id}))
        return {"user_id": user_id, "result": result}
    except Exception:
        return {"user_id": user_id, "status": "failed"}