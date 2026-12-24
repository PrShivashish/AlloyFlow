"""Only demo and procurement endpoints are exposed on the public host."""

import secrets

from django.http import JsonResponse
from django.urls import path

from .urls import handler404, handler500  # noqa: F401
from .urls import urlpatterns as routes


def live(request):
    return JsonResponse({"status": "ok"})


urlpatterns = [path("livez", live)] + [
    route
    for route in routes
    if not str(route.pattern).startswith(
        ("api/v1/auth/", "api/v1/workspaces/", "api/v1/invitations/", "api/v1/session/login/")
    )
]


class VisitorCookie:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        key = "__Host-af_visitor"
        visitor = request.get_signed_cookie(key, default=None, max_age=10800)
        if not visitor:
            visitor = secrets.token_hex(16)
        request.demo_visitor = visitor
        response = self.get_response(request)
        if request.path == "/api/v1/session/":
            response.set_signed_cookie(
                key, visitor, secure=True, httponly=True, samesite="Lax", max_age=10800
            )
        return response
