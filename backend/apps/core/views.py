"""Health and capability-aware readiness endpoint."""

from django.conf import settings
from django.db import DatabaseError, connection
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView


class HealthView(APIView):
    """Unauthenticated DB & capability readiness probe exposing no secrets or versions."""

    authentication_classes: list[type] = []
    permission_classes = [AllowAny]

    def get(self, request: Request) -> Response:
        del request
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()

                if connection.vendor == "postgresql":
                    checks: list[tuple[str, str]] = []
                    if getattr(settings, "ALLOYFLOW_DEMO_ENABLED", False):
                        checks.extend(
                            [
                                ("identity_organization", "INSERT"),
                                ("identity_demoworkspace", "INSERT"),
                                ("identity_membership", "INSERT"),
                            ]
                        )
                    if getattr(settings, "ALLOYFLOW_REGISTRATION_ENABLED", False):
                        checks.extend(
                            [
                                ("identity_useraccount", "INSERT"),
                                ("identity_actiontoken", "INSERT"),
                                ("catalog_supplier", "INSERT"),
                                ("catalog_material", "INSERT"),
                            ]
                        )
                    for table_name, privilege in checks:
                        cursor.execute(
                            "SELECT has_table_privilege(current_user, %s, %s)",
                            [table_name, privilege],
                        )
                        row = cursor.fetchone()
                        if not row or not row[0]:
                            return Response(
                                {"status": "degraded"},
                                status=status.HTTP_503_SERVICE_UNAVAILABLE,
                            )
        except DatabaseError:
            return Response(
                {"status": "degraded"},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response({"status": "ok"}, status=status.HTTP_200_OK)
