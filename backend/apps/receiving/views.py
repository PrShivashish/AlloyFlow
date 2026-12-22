"""Receipt list and weighbridge receipt posting endpoints."""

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
from apps.reconciliation.domain import (
    REJECTION_CODES,
    compute_allowed_variance_kg,
    compute_receipt_result,
    format_quality_case_label,
    format_weight_case_label,
    is_out_of_tolerance,
)
from apps.reconciliation.models import CaseKind
from apps.reconciliation.selectors import fmt_utc

from .models import Receipt
from .services import post_receipt


class OrderReceiptsListView(APIView):
    """Paginated receipts for an order (oldest first) including inspection and cases."""

    @consistent_read()
    def get(self, request: Request, order_id: uuid.UUID) -> Response:
        membership = get_active_membership(request.user)
        po = (
            PurchaseOrder.objects.select_related("line")
            .filter(pk=order_id, plant=membership.plant)
            .first()
        )
        if po is None:
            raise DomainError(
                code="NOT_FOUND",
                message="Resource not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )

        tolerance_pct = po.line.tolerance_pct
        qs = (
            Receipt.objects.filter(line__purchase_order=po, plant=membership.plant)
            .select_related("recorded_by", "inspection", "inspection__inspector")
            .prefetch_related("cases")
            .order_by("created_at", "id")
        )
        items, meta = paginate_queryset(qs, request)
        results = []
        for receipt in items:
            inspection = getattr(receipt, "inspection", None)
            if inspection is None:
                result_code = "PENDING"
                insp_payload = None
                rejection_code = ""
            else:
                result_code = compute_receipt_result(
                    inspection.accepted_kg, inspection.rejected_kg
                )
                rejection_code = inspection.rejection_code
                insp_payload = {
                    "id": str(inspection.id),
                    "evidence_ref": inspection.evidence_ref,
                    "accepted_kg": fmt_kg(inspection.accepted_kg),
                    "rejected_kg": fmt_kg(inspection.rejected_kg),
                    "rejection_code": inspection.rejection_code or None,
                    "rejection_label": (
                        REJECTION_CODES.get(inspection.rejection_code)
                        if inspection.rejection_code
                        else None
                    ),
                    "note": inspection.note,
                    "inspector_label": inspection.inspector.display_name,
                    "created_at": fmt_utc(inspection.created_at),
                }

            allowed_var = compute_allowed_variance_kg(receipt.declared_kg, tolerance_pct)
            within_tol = not is_out_of_tolerance(
                receipt.variance_kg, receipt.declared_kg, tolerance_pct
            )
            cases_payload = [
                {
                    "id": str(case.id),
                    "kind": case.kind,
                    "status": case.status,
                    "affected_kg": fmt_kg(case.affected_kg),
                    "label": (
                        format_weight_case_label(case.affected_kg)
                        if case.kind == CaseKind.WEIGHT
                        else format_quality_case_label(rejection_code, case.affected_kg)
                    ),
                }
                for case in receipt.cases.all()
            ]
            results.append(
                {
                    "id": str(receipt.id),
                    "line_id": str(receipt.line_id),
                    "challan": receipt.challan,
                    "ticket": receipt.ticket,
                    "lot": receipt.lot,
                    "declared_kg": fmt_kg(receipt.declared_kg),
                    "gross_kg": fmt_kg(receipt.gross_kg),
                    "tare_kg": fmt_kg(receipt.tare_kg),
                    "net_kg": fmt_kg(receipt.net_kg),
                    "variance_kg": fmt_kg(receipt.variance_kg),
                    "allowed_variance_kg": fmt_kg(allowed_var),
                    "within_tolerance": within_tol,
                    "result": result_code,
                    "recorded_by_label": receipt.recorded_by.display_name,
                    "created_at": fmt_utc(receipt.created_at),
                    "inspection": insp_payload,
                    "cases": cases_payload,
                }
            )
        return Response(paginated_response_dict(results, meta), status=status.HTTP_200_OK)


class PostReceiptView(APIView):
    """Post a weighbridge receipt against a PO line (STORES role only)."""

    def post(self, request: Request, line_id: uuid.UUID) -> Response:
        membership = get_active_membership(request.user)
        idempotency_key = parse_idempotency_key(request)
        if_match_version = parse_if_match(request)
        request_id = get_request_id(request)
        payload, http_status = post_receipt(
            membership=membership,
            line_id=line_id,
            raw_data=request.data,
            idempotency_key=idempotency_key,
            if_match_version=if_match_version,
            request_id=request_id,
        )
        return Response(payload, status=http_status)
