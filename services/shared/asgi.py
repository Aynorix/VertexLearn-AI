"""ASGI middleware that strips a URL prefix from the request path before it
reaches a FastAPI app. Used on Vercel where Python services are mounted at
/api/services/<name> but their routes expect /api/v1/... paths."""

class ServicePathStripper:
    def __init__(self, app, prefix: str):
        self.app = app
        self.prefix = prefix.rstrip("/")

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and scope.get("path", "").startswith(self.prefix + "/"):
            scope["path"] = scope["path"][len(self.prefix):] or "/"
            raw = scope.get("raw_path", b"")
            if raw.startswith(self.prefix.encode() + b"/"):
                scope["raw_path"] = raw[len(self.prefix):] or b"/"
        await self.app(scope, receive, send)
