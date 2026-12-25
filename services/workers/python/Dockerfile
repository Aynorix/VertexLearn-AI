FROM python:3.11-slim

WORKDIR /app

RUN pip install --no-cache-dir celery[redis] httpx openpyxl python-dotenv redis

COPY services/shared ./services/shared
COPY services/workers/python ./services/workers/python

CMD ["celery", "-A", "services.workers.python.tasks", "worker", "--loglevel=info"]