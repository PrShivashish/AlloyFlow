"""Purchase order list, issue, detail, and close endpoints."""

import uuid

from django.db.models import Exists, OuterRef, Q
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.domain import (
    fmt_kg,
    fmt_pct,
    normalize_ref,
    parse_bool_query,
    parse_idempotency_key,
    parse_if_match,
)
from apps.core.errors import DomainError, get_request_id
from apps.core.locking import consistent_read
from apps.core.pagination import paginate_queryset, paginated_response_dict
from apps.identity.auth import get_active_membership
from apps.receiving.models import Receipt
from apps.reconciliation.domain import derive_next_action, derive_progress
from apps.reconciliation.models import CaseStatus, DiscrepancyCase
from apps.reconciliation.selectors import (
    fmt_utc,
    get_case_counts_map,
    get_line_totals_map,
    get_order_detail_payload,
)

from .models import POStatus, PurchaseOrder
from .services import close_order, issue_order


class OrdersListCreateView(APIView):
    """List plant-scoped purchase orders (GET) or issue a new order (POST, BUYER)."""

    @consistent_read()
    def get(self, request: Request) -> Response:
        membership = get_active_membership(request.user)
        qs = (
            PurchaseOrder.objects.filter(plant=membership.plant)
            .select_related("supplier", "buyer", "line", "line__material")
            .order_by("-created_at", "-id")
        )

        q = request.query_params.get("q", "").strip()
        if q:
            # One PO can contain multiple matching tickets. Avoid duplicating
            # order rows or distorting pagination by joining those tickets.
            matching_load = Receipt.objects.filter(
                Q(lot__icontains=q) | Q(ticket__icontains=q) | Q(challan__icontains=q),
                plant=membership.plant,
                line__purchase_order=OuterRef("pk"),
            )
            qs = qs.filter(
                Q(number__icontains=q)
                | Q(supplier__name__icontains=q)
                | Q(supplier__code__icontains=q)
                | Q(line__material_name__icontains=q)
                | Q(line__grade__icontains=q)
                | Q(line__spec_ref__icontains=q)
                | Exists(matching_load)
            )

        supplier_param = request.query_params.get("supplier", "").strip()
        if supplier_param:
            try:
                supplier_uuid = uuid.UUID(supplier_param)
                qs = qs.filter(supplier_id=supplier_uuid)
            except ValueError:
                code = normalize_ref(supplier_param, field_name="supplier")
                qs = qs.filter(supplier__code=code)

        status_param = request.query_params.get("status", "").strip()
        if status_param:
            upper_status = status_param.upper()
            if upper_status not in {POStatus.OPEN, POStatus.CLOSED}:
                raise DomainError(
                    code="INVALID_FIELD",
                    message="status query parameter must be OPEN or CLOSED.",
                    status_code=status.HTTP_400_BAD_REQUEST,
                    field_errors={"status": ["Use OPEN or CLOSED."]},
                )
            qs = qs.filter(status=upper_status)

        pending_flag = parse_bool_query(request.query_params.get("pending"), "pending")
        if pending_flag is not None:
            pending_subq = Receipt.objects.filter(
                line__purchase_order=OuterRef("pk"),
                inspection__isnull=True,
            )
            qs = qs.annotate(_has_pending=Exists(pending_subq)).filter(_has_pending=pending_flag)

        open_cases_flag = parse_bool_query(
            request.query_params.get("has_open_cases"), "has_open_cases"
        )
        if open_cases_flag is not None:
            case_subq = DiscrepancyCase.objects.filter(
                receipt__line__purchase_order=OuterRef("pk"),
                status=CaseStatus.OPEN,
            )
            qs = qs.annotate(_has_open_cases=Exists(case_subq)).filter(
                _has_open_cases=open_cases_flag
            )

        items, meta = paginate_queryset(qs, request)
        line_map = {po.line.id: po.line.ordered_kg for po in items}
        line_ids = list(line_map.keys())
        totals_map = get_line_totals_map(line_map)
        case_counts_map = get_case_counts_map(line_ids)

        results = []
        for po in items:
            line = po.line
            totals = totals_map[line.id]
            open_case_count, total_case_count = case_counts_map[line.id]
            progress = derive_progress(
                status=po.status,
                ordered_kg=totals.ordered_kg,
                received_kg=totals.received_kg,
                accepted_kg=totals.accepted_kg,
                pending_kg=totals.pending_kg,
            )
            next_action = derive_next_action(
                status=po.status,
                ordered_kg=totals.ordered_kg,
                received_kg=totals.received_kg,
                accepted_kg=totals.accepted_kg,
                rejected_kg=totals.rejected_kg,
                pending_kg=totals.pending_kg,
                open_case_count=open_case_count,
            )
            results.append(
                {
                    "id": str(po.id),
                    "line_id": str(line.id),
                    "number": po.number,
                    "supplier_id": str(po.supplier_id),
                    "supplier_code": po.supplier.code,
                    "supplier_name": po.supplier.name,
                    "material_name": line.material_name,
                    "grade": line.grade,
                    "spec_ref": line.spec_ref,
                    "spec_revision": line.spec_revision,
                    "ordered_kg": fmt_kg(line.ordered_kg),
                    "tolerance_pct": fmt_pct(line.tolerance_pct),
                    "due_date": po.due_date.isoformat(),
                    "status": po.status,
                    "progress": progress,
                    "received_kg": fmt_kg(totals.received_kg),
                    "accepted_kg": fmt_kg(totals.accepted_kg),
                    "rejected_kg": fmt_kg(totals.rejected_kg),
                    "pending_kg": fmt_kg(totals.pending_kg),
                    "outstanding_kg": fmt_kg(totals.outstanding_kg),
                    "receivable_kg": fmt_kg(totals.receivable_kg),
                    "open_case_count": open_case_count,
                    "total_case_count": total_case_count,
                    "version": line.version,
                    "issuer_label": po.buyer.display_name,
                    "is_issuer": po.buyer_id == membership.id,
                    "next_action": next_action,
                    "created_at": fmt_utc(po.created_at),
                }
            )
        return Response(paginated_response_dict(results, meta), status=status.HTTP_200_OK)

    def post(self, request: Request) -> Response:
        membership = get_active_membership(request.user)
        idempotency_key = parse_idempotency_key(request)
        request_id = get_request_id(request)
        payload, http_status = issue_order(
            membership=membership,
            raw_data=request.data,
            idempotency_key=idempotency_key,
            request_id=request_id,
        )
        return Response(payload, status=http_status)


class OrderDetailView(APIView):
    """Return authoritative PO detail with ETag set to the current line version."""

    @consistent_read()
    def get(self, request: Request, order_id: uuid.UUID) -> Response:
        membership = get_active_membership(request.user)
        po = (
            PurchaseOrder.objects.select_related("supplier", "buyer", "line", "line__material")
            .filter(pk=order_id, plant=membership.plant)
            .first()
        )
        if po is None:
            raise DomainError(
                code="NOT_FOUND",
                message="Resource not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        payload = get_order_detail_payload(po, membership)
        response = Response(payload, status=status.HTTP_200_OK)
        response["ETag"] = f'"{payload["version"]}"'
        return response


class CloseOrderView(APIView):
    """Close a fulfilled, case-free purchase order (issuing buyer only)."""

    def post(self, request: Request, order_id: uuid.UUID) -> Response:
        membership = get_active_membership(request.user)
        idempotency_key = parse_idempotency_key(request)
        if_match_version = parse_if_match(request)
        request_id = get_request_id(request)
        payload, http_status = close_order(
            membership=membership,
            order_id=order_id,
            raw_data=request.data,
            idempotency_key=idempotency_key,
            if_match_version=if_match_version,
            request_id=request_id,
        )
        return Response(payload, status=http_status)
