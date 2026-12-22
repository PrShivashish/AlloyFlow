"""Discrepancy case list and resolve endpoints."""

import uuid

from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.domain import fmt_kg, parse_idempotency_key, parse_if_match
from apps.core.errors import DomainError, get_request_id
from apps.core.locking import consistent_read
from apps.core.pagination import paginate_queryset, paginated_response_dict
from apps.identity.auth import get_active_membership
from apps.purchasing.models import PurchaseOrder

from .domain import (
    RESOLUTION_OUTCOMES,
    format_quality_case_label,
    format_weight_case_label,
)
from .models import CaseKind, DiscrepancyCase
from .selectors import fmt_utc
from .services import resolve_case


def _case_label(case: DiscrepancyCase) -> str:
    if case.kind == CaseKind.WEIGHT:
        return format_weight_case_label(case.affected_kg)
    inspection = getattr(case.receipt, "inspection", None)
    rejection_code = inspection.rejection_code if inspection is not None else ""
    return format_quality_case_label(rejection_code, case.affected_kg)


class OrderCasesListView(APIView):
    """Paginated list of discrepancy cases for an order (oldest first)."""

    @consistent_read()
    def get(self, request: Request, order_id: uuid.UUID) -> Response:
        membership = get_active_membership(request.user)
        po = PurchaseOrder.objects.filter(pk=order_id, plant=membership.plant).first()
        if po is None:
            raise DomainError(
                code="NOT_FOUND",
                message="Resource not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        qs = (
            DiscrepancyCase.objects.filter(
                receipt__line__purchase_order=po,
                plant=membership.plant,
            )
            .select_related("receipt", "receipt__inspection", "owner", "resolver")
            .order_by("created_at", "id")
        )
        items, meta = paginate_queryset(qs, request)
        results = []
        for case in items:
            inspection = getattr(case.receipt, "inspection", None)
            evidence_src = (
                case.receipt.challan
                if case.kind == CaseKind.WEIGHT
                else (inspection.evidence_ref if inspection is not None else case.receipt.ticket)
            )
            results.append(
                {
                    "id": str(case.id),
                    "receipt_id": str(case.receipt_id),
                    "ticket": case.receipt.ticket,
                    "challan": case.receipt.challan,
                    "lot": case.receipt.lot,
                    "kind": case.kind,
                    "status": case.status,
                    "affected_kg": fmt_kg(case.affected_kg),
                    "label": _case_label(case),
                    "owner_id": str(case.owner_id),
                    "owner_label": case.owner.display_name,
                    "is_owner": case.owner_id == membership.id,
                    "evidence_ref_source": evidence_src,
                    "opened_at": fmt_utc(case.opened_at),
                    "outcome": case.outcome or None,
                    "outcome_label": RESOLUTION_OUTCOMES.get(case.outcome)
                    if case.outcome
                    else None,
                    "resolution_evidence_ref": case.resolution_evidence_ref or None,
                    "resolution_note": case.resolution_note or None,
                    "resolver_label": case.resolver.display_name if case.resolver else None,
                    "resolved_at": fmt_utc(case.resolved_at),
                }
            )
        return Response(paginated_response_dict(results, meta), status=status.HTTP_200_OK)


class ResolveCaseView(APIView):
    """Resolve an open discrepancy case (issuing buyer only)."""

    def post(self, request: Request, case_id: uuid.UUID) -> Response:
        membership = get_active_membership(request.user)
        idempotency_key = parse_idempotency_key(request)
        if_match_version = parse_if_match(request)
        request_id = get_request_id(request)
        payload, http_status = resolve_case(
            membership=membership,
            case_id=case_id,
            raw_data=request.data,
            idempotency_key=idempotency_key,
            if_match_version=if_match_version,
            request_id=request_id,
        )
        return Response(payload, status=http_status)
