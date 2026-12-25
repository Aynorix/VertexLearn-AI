import logging
import sys
import time
import uuid
from typing import Callable

import structlog

_metrics: list[str] = []
_metrics_lock = __import__("threading").RLock()


def setup_logging(service_name: str) -> None:
    logging.basicConfig(
        format="%(message)s",
        stream=sys.stdout,
        level=logging.INFO,
    )

    structlog.configure(
        processors=[
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.add_log_level,
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(logging.INFO),
        context_class=dict,
        logger_factory=structlog.PrintLoggerFactory(),
        cache_logger_on_first_use=True,
    )


def get_logger(name: str):
    return structlog.get_logger(name)


def increment_counter(name: str, labels: dict | None = None) -> None:
    with _metrics_lock:
        label_str = ",".join(f'{k}="{v}"' for k, v in (labels or {}).items())
        _metrics.append(f"{name}{{{label_str}}} 1")


def get_metrics() -> str:
    with _metrics_lock:
        lines = [
            "# HELP vertexlearn_http_requests Total HTTP requests",
            "# TYPE vertexlearn_http_requests counter",
            "vertexlearn_http_requests_total",
            "",
        ]
        lines.extend(_metrics)
    return "\n".join(lines) + "\n"


def add_metrics_endpoint(app) -> None:
    from fastapi import Response

    @app.get("/metrics")
    async def metrics():
        return Response(content=get_metrics(), media_type="text/plain")


# Middleware helper for FastAPI request ID + timing
async def log_request_middleware(request, call_next: Callable, logger) -> object:
    request_id = request.headers.get("x-request-id") or uuid.uuid4().hex
    start = time.time()
    try:
        response = await call_next(request)
        duration_ms = round((time.time() - start) * 1000, 2)
        logger.info(
            "http_request",
            method=request.method,
            path=request.url.path,
            status_code=response.status_code,
            duration_ms=duration_ms,
            request_id=request_id,
        )
        increment_counter("vertexlearn_http_requests", {"status": str(response.status_code)})
        response.headers["X-Request-ID"] = request_id
        return response
    except Exception as exc:
        duration_ms = round((time.time() - start) * 1000, 2)
        logger.error(
            "http_request_error",
            method=request.method,
            path=request.url.path,
            error=str(exc),
            duration_ms=duration_ms,
            request_id=request_id,
        )
        raise