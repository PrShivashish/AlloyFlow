"""Request ID correlation, safe structured request logging, and cache prevention."""

import json
import logging
import re
import time
import uuid
from collections.abc import Callable

from django.http import HttpRequest, HttpResponse

REQUEST_ID_PATTERN = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
logger = logging.getLogger("alloyflow.request")


class RequestIDMiddleware:
    """Attach a validated/generated request ID and emit safe structured access logs."""

    def __init__(self, get_response: Callable[[HttpRequest], HttpResponse]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        incoming = request.headers.get("X-Request-ID", "")
        if incoming and REQUEST_ID_PATTERN.fullmatch(incoming):
            request_id = incoming
        else:
            request_id = f"req_{uuid.uuid4().hex}"
        request.request_id = request_id  # type: ignore[attr-defined]

        started = time.monotonic()
        response = self.get_response(request)
        duration_ms = round((time.monotonic() - started) * 1000, 2)

        response["X-Request-ID"] = request_id

        user = getattr(request, "user", None)
        actor_id = (
            str(user.pk)
            if user is not None and getattr(user, "is_authenticated", False) and user.pk is not None
            else None
        )
        # Never log query strings, bodies, cookies, headers, tokens, passwords, or notes.
        logger.info(
            json.dumps(
                {
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.path,
                    "status": response.status_code,
                    "duration_ms": duration_ms,
                    "actor_id": actor_id,
                },
                separators=(",", ":"),
            )
        )
        return response


class NoStoreAPIMiddleware:
    """Prevent shared or browser caching of authenticated API responses."""

    def __init__(self, get_response: Callable[[HttpRequest], HttpResponse]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        response = self.get_response(request)
        if request.path.startswith("/api/"):
            response["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
            response["Pragma"] = "no-cache"
            existing_vary = response.get("Vary", "")
            if "cookie" not in existing_vary.lower():
                response["Vary"] = f"{existing_vary}, Cookie" if existing_vary else "Cookie"
        return response
