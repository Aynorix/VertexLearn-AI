import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "services" / "assessment-service" / "app"))

from main import app as _original_app  # noqa: E402
from shared.asgi import ServicePathStripper  # noqa: E402

app = ServicePathStripper(_original_app, "/api/services/assessment")
