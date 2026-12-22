"""Typed domain error and unified DRF/Django JSON exception handling."""

import logging
import uuid
from typing import Any

from django.http import JsonResponse
from rest_framework import status
from rest_framework.exceptions import (
    APIException,
    AuthenticationFailed,
    MethodNotAllowed,
    NotAuthenticated,
    NotFound,
    ParseError,
    PermissionDenied,
    Throttled,
    UnsupportedMediaType,
    ValidationError,
)
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger("alloyflow")


class DomainError(Exception):
    """Application-level error normalized into the frozen API error envelope."""

    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        field_errors: dict[str, list[str]] | None = None,
        details: dict[str, Any] | None = None,
        retry_after: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.field_errors = field_errors if field_errors is not None else {}
        self.details = details
        self.retry_after = retry_after


def get_request_id(request: Any) -> str:
    """Retrieve or generate a safe correlation request ID."""
    req_id = getattr(request, "request_id", None) if request is not None else None
    if isinstance(req_id, str) and req_id:
        return req_id
    return f"req_{uuid.uuid4().hex}"


def build_error_payload(
    code: str,
    message: str,
    request_id: str,
    field_errors: dict[str, list[str]] | None = None,
    details: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Construct the frozen v1 error JSON payload."""
    payload: dict[str, Any] = {
        "code": code,
        "message": message,
        "field_errors": field_errors if field_errors is not None else {},
        "request_id": request_id,
    }
    if details is not None:
        payload["details"] = details
    return payload


def _normalize_drf_validation_errors(detail: Any) -> dict[str, list[str]]:
    if isinstance(detail, dict):
        result: dict[str, list[str]] = {}
        for key, value in detail.items():
            if isinstance(value, list):
                result[str(key)] = [str(item) for item in value]
            else:
                result[str(key)] = [str(value)]
        return result
    if isinstance(detail, list):
        return {"non_field_errors": [str(item) for item in detail]}
    return {"non_field_errors": [str(detail)]}


def custom_exception_handler(exc: Exception, context: dict[str, Any]) -> Response:
    """Normalize every exception into the frozen AlloyFlow error envelope."""
    request = context.get("request")
    request_id = get_request_id(request)

    if isinstance(exc, DomainError):
        payload = build_error_payload(
            code=exc.code,
            message=exc.message,
            request_id=request_id,
            field_errors=exc.field_errors,
            details=exc.details,
        )
        response = Response(payload, status=exc.status_code)
        if exc.retry_after is not None:
            response["Retry-After"] = str(exc.retry_after)
        return response

    if isinstance(exc, (NotAuthenticated, AuthenticationFailed)):
        return Response(
            build_error_payload(
                code="AUTH_REQUIRED",
                message="Authentication required. Sign in to continue.",
                request_id=request_id,
            ),
            status=status.HTTP_401_UNAUTHORIZED,
        )

    if isinstance(exc, PermissionDenied):
        raw_msg = str(getattr(exc, "detail", exc))
        if "csrf" in raw_msg.lower():
            return Response(
                build_error_payload(
                    code="CSRF_FAILED",
                    message="CSRF verification failed. Refresh and try again.",
                    request_id=request_id,
                ),
                status=status.HTTP_403_FORBIDDEN,
            )
        return Response(
            build_error_payload(
                code="ROLE_DENIED",
                message="You do not have permission to perform this action.",
                request_id=request_id,
            ),
            status=status.HTTP_403_FORBIDDEN,
        )

    if isinstance(exc, NotFound):
        return Response(
            build_error_payload(
                code="NOT_FOUND",
                message="Resource not found.",
                request_id=request_id,
            ),
            status=status.HTTP_404_NOT_FOUND,
        )

    if isinstance(exc, ValidationError):
        return Response(
            build_error_payload(
                code="INVALID_FIELD",
                message="Please correct the highlighted fields.",
                request_id=request_id,
                field_errors=_normalize_drf_validation_errors(exc.detail),
            ),
            status=status.HTTP_400_BAD_REQUEST,
        )

    if isinstance(exc, (ParseError, UnsupportedMediaType)):
        return Response(
            build_error_payload(
                code="INVALID_FIELD",
                message="Invalid JSON request body or content type.",
                request_id=request_id,
            ),
            status=status.HTTP_400_BAD_REQUEST,
        )

    if isinstance(exc, MethodNotAllowed):
        return Response(
            build_error_payload(
                code="INVALID_FIELD",
                message="HTTP method not allowed on this endpoint.",
                request_id=request_id,
            ),
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )

    if isinstance(exc, Throttled):
        wait = int(exc.wait) + 1 if exc.wait is not None else 60
        response = Response(
            build_error_payload(
                code="RATE_LIMITED",
                message="Too many requests. Please wait before trying again.",
                request_id=request_id,
            ),
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
        response["Retry-After"] = str(wait)
        return response

    if isinstance(exc, APIException):
        drf_resp = drf_exception_handler(exc, context)
        sc = drf_resp.status_code if drf_resp is not None else status.HTTP_400_BAD_REQUEST
        code = "INTERNAL_ERROR" if sc >= 500 else "INVALID_FIELD"
        return Response(
            build_error_payload(
                code=code,
                message="Request could not be completed.",
                request_id=request_id,
            ),
            status=sc,
        )

    # Unexpected exception: log safe metadata only, never leak internals or traceback.
    logger.error("unhandled_exception request_id=%s error_type=%s", request_id, type(exc).__name__)
    return Response(
        build_error_payload(
            code="INTERNAL_ERROR",
            message="An unexpected error occurred. Quote the request ID for support.",
            request_id=request_id,
        ),
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def json_error_404(request: Any, exception: Exception | None = None) -> JsonResponse:
    """Return frozen JSON envelope for unmatched URLs."""
    del exception
    request_id = get_request_id(request)
    response = JsonResponse(
        build_error_payload(
            code="NOT_FOUND",
            message="Resource not found.",
            request_id=request_id,
        ),
        status=404,
    )
    response["X-Request-ID"] = request_id
    return response


def json_error_500(request: Any) -> JsonResponse:
    """Return frozen JSON envelope for unhandled server errors."""
    request_id = get_request_id(request)
    response = JsonResponse(
        build_error_payload(
            code="INTERNAL_ERROR",
            message="An unexpected error occurred. Quote the request ID for support.",
            request_id=request_id,
        ),
        status=500,
    )
    response["X-Request-ID"] = request_id
    return response
