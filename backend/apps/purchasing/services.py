"""Purchase order issuance and closure services."""

import uuid
from decimal import Decimal
from typing import Any

from django.db import DatabaseError, IntegrityError, transaction
from django.utils import timezone
from rest_framework import status

from apps.catalog.models import Material, Supplier
from apps.core.domain import (
    fmt_kg,
    fmt_pct,
    normalize_ref,
    parse_decimal_kg,
    parse_decimal_pct,
    parse_iso_date,
    parse_uuid,
    reject_unknown_fields,
)
from apps.core.errors import DomainError
from apps.core.idempotency import canonical_fingerprint, finalize_action_key, reserve_action_key
from apps.core.locking import (
    is_lock_or_deadlock_error,
    service_busy_error,
    set_local_lock_timeout,
)
from apps.history.models import AuditAction
from apps.history.services import append_audit_event
from apps.identity.auth import recheck_active_membership, require_role
from apps.identity.models import Membership, Role
from apps.reconciliation.domain import compute_closure_blockers
from apps.reconciliation.selectors import (
    build_stale_version_details,
    get_case_counts,
    get_line_totals,
)

from .models import POStatus, PurchaseOrder, PurchaseOrderLine

ISSUE_ORDER_FIELDS = frozenset(
    {"number", "supplier_id", "material_id", "ordered_kg", "due_date", "tolerance_pct"}
)


def issue_order(
    *,
    membership: Membership,
    raw_data: Any,
    idempotency_key: str,
    request_id: str,
) -> tuple[dict[str, Any], int]:
    """Issue a new single-line PO with frozen material snapshot and PO_ISSUED event."""
    require_role(membership, [Role.BUYER])
    data = reject_unknown_fields(raw_data, ISSUE_ORDER_FIELDS)

    number = normalize_ref(data.get("number"), field_name="number")
    supplier_id = parse_uuid(data.get("supplier_id"), field_name="supplier_id")
    material_id = parse_uuid(data.get("material_id"), field_name="material_id")
    ordered_kg = parse_decimal_kg(data.get("ordered_kg"), field_name="ordered_kg")
    due_date = parse_iso_date(data.get("due_date"), field_name="due_date")
    tolerance_pct = parse_decimal_pct(data.get("tolerance_pct"), field_name="tolerance_pct")

    fingerprint = canonical_fingerprint(
        operation="PO_ISSUED",
        target_id=None,
        payload={
            "number": number,
            "supplier_id": str(supplier_id),
            "material_id": str(material_id),
            "ordered_kg": fmt_kg(ordered_kg),
            "due_date": due_date.isoformat(),
            "tolerance_pct": fmt_pct(tolerance_pct),
        },
    )

    try:
        with transaction.atomic():
            set_local_lock_timeout()
            action_key, replay = reserve_action_key(
                plant=membership.plant,
                user=membership.user,
                key=idempotency_key,
                operation="PO_ISSUED",
                fingerprint=fingerprint,
                request_id=request_id,
            )
            if replay is not None:
                fresh_replay = recheck_active_membership(membership)
                require_role(fresh_replay, [Role.BUYER])
                return replay, status.HTTP_200_OK
            if action_key is None:
                raise RuntimeError("Idempotency reservation missing without replay payload.")

            fresh_membership = recheck_active_membership(membership)
            require_role(fresh_membership, [Role.BUYER])

            if fresh_membership.plant.organization.is_demo:
                from django.conf import settings as django_settings

                max_orders = int(django_settings.ALLOYFLOW_DEMO_MAX_ORDERS_PER_WORKSPACE)
                if PurchaseOrder.objects.filter(plant=fresh_membership.plant).count() >= max_orders:
                    raise DomainError(
                        code="RATE_LIMITED",
                        message=(
                            f"Demo workspace limit reached ({max_orders} orders). "
                            "Reset the demo to continue exploring."
                        ),
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    )

            supplier = Supplier.objects.filter(
                pk=supplier_id,
                plant=fresh_membership.plant,
                is_active=True,
            ).first()
            if supplier is None:
                raise DomainError(
                    code="INVALID_FIELD",
                    message="Selected supplier is not active at this plant.",
                    status_code=status.HTTP_400_BAD_REQUEST,
                    field_errors={"supplier_id": ["Choose an active supplier for this plant."]},
                )

            material = Material.objects.filter(
                pk=material_id,
                plant=fresh_membership.plant,
                is_active=True,
            ).first()
            if material is None:
                raise DomainError(
                    code="INVALID_FIELD",
                    message="Selected material is not active at this plant.",
                    status_code=status.HTTP_400_BAD_REQUEST,
                    field_errors={"material_id": ["Choose an active material for this plant."]},
                )

            try:
                with transaction.atomic():
                    po = PurchaseOrder.objects.create(
                        plant=fresh_membership.plant,
                        number=number,
                        supplier=supplier,
                        buyer=fresh_membership,
                        due_date=due_date,
                        status=POStatus.OPEN,
                    )
            except IntegrityError as err:
                raise DomainError(
                    code="DUPLICATE_ORDER",
                    message="A purchase order with this number already exists at this plant.",
                    status_code=status.HTTP_409_CONFLICT,
                    field_errors={"number": ["This PO number is already used at this plant."]},
                ) from err

            line = PurchaseOrderLine.objects.create(
                purchase_order=po,
                material=material,
                material_name=material.name,
                grade=material.grade,
                spec_ref=material.spec_ref,
                spec_revision=material.spec_revision,
                ordered_kg=ordered_kg,
                tolerance_pct=tolerance_pct,
                version=1,
            )

            zero = fmt_kg(Decimal("0.000"))
            ordered_fmt = fmt_kg(ordered_kg)
            after_qty = {
                "received_kg": zero,
                "accepted_kg": zero,
                "rejected_kg": zero,
                "pending_kg": zero,
                "outstanding_kg": ordered_fmt,
                "receivable_kg": ordered_fmt,
            }
            append_audit_event(
                purchase_order=po,
                plant=fresh_membership.plant,
                version=1,
                action=AuditAction.PO_ISSUED,
                reference=po.number,
                actor=fresh_membership,
                role=fresh_membership.role,
                request_id=request_id,
                before_quantities={},
                after_quantities=after_qty,
                related_case_ids=[],
            )

            response_payload = {
                "resource_id": str(po.id),
                "order_id": str(po.id),
                "line_id": str(line.id),
                "version": 1,
                "replayed": False,
                "request_id": request_id,
            }
            finalize_action_key(
                action_key=action_key,
                outcome_id=po.id,
                order_id=po.id,
                committed_version=1,
                response_payload=response_payload,
            )
            return response_payload, status.HTTP_201_CREATED
    except DatabaseError as err:
        if is_lock_or_deadlock_error(err):
            raise service_busy_error() from err
        raise


def close_order(
    *,
    membership: Membership,
    order_id: uuid.UUID,
    raw_data: Any,
    idempotency_key: str,
    if_match_version: int,
    request_id: str,
) -> tuple[dict[str, Any], int]:
    """Close a fully fulfilled PO with zero pending kg and zero open cases (issuer only)."""
    require_role(membership, [Role.BUYER])
    reject_unknown_fields(raw_data, set())

    po_lookup = PurchaseOrder.objects.filter(pk=order_id, plant=membership.plant).first()
    if po_lookup is None:
        raise DomainError(
            code="NOT_FOUND",
            message="Resource not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if po_lookup.buyer_id != membership.id:
        raise DomainError(
            code="ROLE_DENIED",
            message="Only the issuing buyer can close this purchase order.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    fingerprint = canonical_fingerprint(
        operation="PO_CLOSED",
        target_id=order_id,
        payload={},
        if_match_version=if_match_version,
    )

    try:
        with transaction.atomic():
            set_local_lock_timeout()
            action_key, replay = reserve_action_key(
                plant=membership.plant,
                user=membership.user,
                key=idempotency_key,
                operation="PO_CLOSED",
                fingerprint=fingerprint,
                request_id=request_id,
            )
            if replay is not None:
                fresh_replay = recheck_active_membership(membership)
                require_role(fresh_replay, [Role.BUYER])
                return replay, status.HTTP_200_OK
            if action_key is None:
                raise RuntimeError("Idempotency reservation missing without replay payload.")

            line = (
                PurchaseOrderLine.objects.select_for_update(of=("self", "purchase_order"))
                .select_related("purchase_order")
                .filter(purchase_order_id=order_id, purchase_order__plant=membership.plant)
                .first()
            )
            if line is None:
                raise DomainError(
                    code="NOT_FOUND",
                    message="Resource not found.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

            fresh_membership = recheck_active_membership(membership)
            require_role(fresh_membership, [Role.BUYER])
            po = line.purchase_order
            if po.buyer_id != fresh_membership.id:
                raise DomainError(
                    code="ROLE_DENIED",
                    message="Only the issuing buyer can close this purchase order.",
                    status_code=status.HTTP_403_FORBIDDEN,
                )

            if line.version != if_match_version:
                raise DomainError(
                    code="STALE_VERSION",
                    message=(
                        "Another user updated this order. "
                        "Review the new balance before posting."
                    ),
                    status_code=status.HTTP_412_PRECONDITION_FAILED,
                    details=build_stale_version_details(line),
                )

            if po.status != POStatus.OPEN:
                raise DomainError(
                    code="ORDER_CLOSED",
                    message="This purchase order is already closed.",
                    status_code=status.HTTP_409_CONFLICT,
                )

            totals = get_line_totals(line)
            open_case_count, _ = get_case_counts(line.id)
            blockers = compute_closure_blockers(
                status=po.status,
                is_issuer=True,
                ordered_kg=totals.ordered_kg,
                accepted_kg=totals.accepted_kg,
                pending_kg=totals.pending_kg,
                open_case_count=open_case_count,
            )
            if blockers:
                raise DomainError(
                    code="CLOSE_BLOCKED",
                    message="This purchase order cannot be closed yet.",
                    status_code=status.HTTP_409_CONFLICT,
                    details={"blockers": blockers},
                )

            quantities = totals.as_dict()
            po.status = POStatus.CLOSED
            po.closed_at = timezone.now()
            po.save(update_fields=["status", "closed_at"])

            line.version += 1
            line.save(update_fields=["version"])

            append_audit_event(
                purchase_order=po,
                plant=fresh_membership.plant,
                version=line.version,
                action=AuditAction.PO_CLOSED,
                reference=po.number,
                actor=fresh_membership,
                role=fresh_membership.role,
                request_id=request_id,
                before_quantities=quantities,
                after_quantities=quantities,
                related_case_ids=[],
            )

            response_payload = {
                "resource_id": str(po.id),
                "order_id": str(po.id),
                "status": POStatus.CLOSED,
                "version": line.version,
                "replayed": False,
                "request_id": request_id,
            }
            finalize_action_key(
                action_key=action_key,
                outcome_id=po.id,
                order_id=po.id,
                committed_version=line.version,
                response_payload=response_payload,
            )
            return response_payload, status.HTTP_200_OK
    except DatabaseError as err:
        if is_lock_or_deadlock_error(err):
            raise service_busy_error() from err
        raise
