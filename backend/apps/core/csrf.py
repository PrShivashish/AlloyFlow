"""Custom JSON CSRF failure view."""

from django.http import HttpRequest, JsonResponse

from .errors import build_error_payload, get_request_id


def csrf_failure(request: HttpRequest, reason: str = "") -> JsonResponse:
    """Return frozen JSON 403 error envelope on CSRF verification failure."""
    del reason
    request_id = get_request_id(request)
    response = JsonResponse(
        build_error_payload(
            code="CSRF_FAILED",
            message="CSRF verification failed. Refresh and try again.",
            request_id=request_id,
        ),
        status=403,
    )
    response["X-Request-ID"] = request_id
    response["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
    response["Pragma"] = "no-cache"
    return response
