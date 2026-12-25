FROM python:3.11-slim

WORKDIR /app

RUN pip install --no-cache-dir fastapi uvicorn[standard] httpx PyJWT openpyxl python-dotenv fpdf2 redis psycopg2-binary

COPY services/shared ./services/shared
COPY services/course-service ./services/course-service

CMD ["python", "-m", "uvicorn", "app.main:app", "--app-dir", "/app/services/course-service", "--host", "0.0.0.0", "--port", "8002"]