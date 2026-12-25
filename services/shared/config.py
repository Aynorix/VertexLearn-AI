import os
from pathlib import Path

from dotenv import load_dotenv

SERVICES_DIR = Path(__file__).resolve().parents[1]
ROOT_DIR = SERVICES_DIR.parent
load_dotenv(ROOT_DIR / ".env")

AUTH_SERVICE_URL = os.getenv("AUTH_SERVICE_URL", "http://127.0.0.1:8001").rstrip("/")
COURSE_SERVICE_URL = os.getenv("COURSE_SERVICE_URL", "http://127.0.0.1:8002").rstrip("/")
ASSESSMENT_SERVICE_URL = os.getenv("ASSESSMENT_SERVICE_URL", "http://127.0.0.1:8003").rstrip("/")
AI_SERVICE_URL = os.getenv("AI_SERVICE_URL", "http://127.0.0.1:8004").rstrip("/")
ENGAGEMENT_SERVICE_URL = os.getenv("ENGAGEMENT_SERVICE_URL", "http://127.0.0.1:8005").rstrip("/")

INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", "vertexlearn-internal-key")

JWT_ACCESS_SECRET = os.getenv("JWT_ACCESS_SECRET", "dev-access-secret")
JWT_ACCESS_EXPIRES_IN = os.getenv("JWT_ACCESS_EXPIRES_IN", "12h")
JWT_REFRESH_EXPIRES_IN = os.getenv("JWT_REFRESH_EXPIRES_IN", "30d")

ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
ANTHROPIC_MODEL = os.getenv("ANTHROPIC_MODEL", "claude-sonnet-4-5")

ROLE_STUDENT = "student"
ROLE_INSTRUCTOR = "instructor"
ROLE_SUPER_ADMIN = "super_admin"
ALL_ROLES = [ROLE_STUDENT, ROLE_INSTRUCTOR, ROLE_SUPER_ADMIN]

# On Vercel the Python services are sibling serverless functions in the same
# deployment, so point internal calls at them over the same origin instead of
# localhost service URLs.
if os.environ.get("VERCEL") and os.environ.get("VERCEL_URL"):
    _origin = os.environ["VERCEL_URL"]
    if not _origin.startswith("http"):
        _origin = "https://" + _origin
    AUTH_SERVICE_URL = f"{_origin}/api/services/auth"
    COURSE_SERVICE_URL = f"{_origin}/api/services/course"
    ASSESSMENT_SERVICE_URL = f"{_origin}/api/services/assessment"
    AI_SERVICE_URL = f"{_origin}/api/services/ai"
    ENGAGEMENT_SERVICE_URL = f"{_origin}/api/services/engagement"
