"""Append-only audit history endpoint."""

import uuid

from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.errors import DomainError
from apps.core.locking import consistent_read
from apps.core.pagination import paginate_queryset, paginated_response_dict
from apps.identity.auth import get_active_membership
from apps.purchasing.models import PurchaseOrder
from apps.reconciliation.selectors import fmt_utc

from .models import AuditEvent


class OrderEventsListView(APIView):
    """Paginated append-only audit events for an order (version ASC)."""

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
            AuditEvent.objects.filter(purchase_order=po, plant=membership.plant)
            .select_related("actor")
            .order_by("version")
        )
        items, meta = paginate_queryset(qs, request)
        results = [
            {
                "id": str(ev.id),
                "version": ev.version,
                "action": ev.action,
                "reference": ev.reference,
                "actor_label": ev.actor.display_name,
                "role": ev.role,
                "request_id": ev.request_id,
                "before_quantities": ev.before_quantities,
                "after_quantities": ev.after_quantities,
                "related_case_ids": ev.related_case_ids,
                "created_at": fmt_utc(ev.created_at),
            }
            for ev in items
        ]
        return Response(paginated_response_dict(results, meta), status=status.HTTP_200_OK)
