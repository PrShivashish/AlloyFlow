"""Interactive demo endpoints enforcing CSRF and strict tenant/persona isolation."""

from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.domain import reject_unknown_fields
from apps.identity.auth import attach_csrf_metadata

from .services import end_demo, reset_demo, start_demo, switch_persona


@method_decorator(csrf_protect, name="dispatch")
class StartDemoView(APIView):
    """Start or resume an isolated interactive demo workspace."""

    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        reject_unknown_fields(request.data, set())
        payload, http_status = start_demo(request)
        return Response(attach_csrf_metadata(payload, request), status=http_status)


@method_decorator(csrf_protect, name="dispatch")
class SwitchPersonaView(APIView):
    """Switch active demo persona strictly inside the caller's own DemoWorkspace."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        payload = switch_persona(request, request.data)
        return Response(attach_csrf_metadata(payload, request), status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class ResetDemoView(APIView):
    """Deactivate the current demo workspace and provision a fresh isolated copy."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        reject_unknown_fields(request.data, set())
        payload = reset_demo(request)
        return Response(attach_csrf_metadata(payload, request), status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class EndDemoView(APIView):
    """End the current demo session and deactivate its workspace."""

    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        reject_unknown_fields(request.data, set())
        payload = end_demo(request)
        return Response(attach_csrf_metadata(payload, request), status=status.HTTP_200_OK)
