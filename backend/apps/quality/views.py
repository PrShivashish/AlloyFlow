"""QA inspection recording endpoint."""

import uuid

from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.domain import parse_idempotency_key, parse_if_match
from apps.core.errors import get_request_id
from apps.identity.auth import get_active_membership

from .services import record_inspection


class RecordInspectionView(APIView):
    """Record a single immutable QA inspection for a receipt (QA role only)."""

    def post(self, request: Request, receipt_id: uuid.UUID) -> Response:
        membership = get_active_membership(request.user)
        idempotency_key = parse_idempotency_key(request)
        if_match_version = parse_if_match(request)
        request_id = get_request_id(request)
        payload, http_status = record_inspection(
            membership=membership,
            receipt_id=receipt_id,
            raw_data=request.data,
            idempotency_key=idempotency_key,
            if_match_version=if_match_version,
            request_id=request_id,
        )
        return Response(payload, status=http_status)
