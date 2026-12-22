"""Atomic weighbridge receipt posting service (STORES role only)."""

import uuid
from typing import Any

from django.db import DatabaseError, IntegrityError, transaction
from rest_framework import status

from apps.core.domain import (
    fmt_kg,
    normalize_ref,
    parse_decimal_kg,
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
from apps.purchasing.models import POStatus, PurchaseOrderLine
from apps.reconciliation.domain import (
    compute_net_kg,
    compute_variance_kg,
    is_out_of_tolerance,
)
from apps.reconciliation.models import CaseKind, CaseStatus, DiscrepancyCase
from apps.reconciliation.selectors import build_stale_version_details, get_line_totals

from .models import Receipt

POST_RECEIPT_FIELDS = frozenset(
    {"challan", "ticket", "lot", "declared_kg", "gross_kg", "tare_kg"}
)


def _duplicate_ticket_error(existing: Receipt) -> DomainError:
    return DomainError(
        code="DUPLICATE_TICKET",
        message="This ticket has already been recorded at this plant.",
        status_code=status.HTTP_409_CONFLICT,
        details={
            "existing_receipt_id": str(existing.id),
            "existing_order_id": str(existing.line.purchase_order_id),
            "existing_order_number": existing.line.purchase_order.number,
        },
    )


def post_receipt(
    *,
    membership: Membership,
    line_id: uuid.UUID,
    raw_data: Any,
    idempotency_key: str,
    if_match_version: int,
    request_id: str,
) -> tuple[dict[str, Any], int]:
    """Post a weighbridge receipt under line row-lock following the 6-step sequence."""
    require_role(membership, [Role.STORES])
    data = reject_unknown_fields(raw_data, POST_RECEIPT_FIELDS)

    challan = normalize_ref(data.get("challan"), field_name="challan")
    ticket = normalize_ref(data.get("ticket"), field_name="ticket")
    lot = normalize_ref(data.get("lot"), field_name="lot")
    declared_kg = parse_decimal_kg(data.get("declared_kg"), field_name="declared_kg")
    gross_kg = parse_decimal_kg(data.get("gross_kg"), field_name="gross_kg")
    tare_kg = parse_decimal_kg(data.get("tare_kg"), field_name="tare_kg")

    if tare_kg >= gross_kg:
        msg = "Tare must be less than gross. Check both ticket readings."
        raise DomainError(
            code="INVALID_FIELD",
            message=msg,
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"tare_kg": [msg]},
        )

    line_lookup = (
        PurchaseOrderLine.objects.select_related("purchase_order")
        .filter(pk=line_id, purchase_order__plant=membership.plant)
        .first()
    )
    if line_lookup is None:
        raise DomainError(
            code="NOT_FOUND",
            message="Resource not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    fingerprint = canonical_fingerprint(
        operation="RECEIPT_POSTED",
        target_id=line_id,
        payload={
            "challan": challan,
            "ticket": ticket,
            "lot": lot,
            "declared_kg": fmt_kg(declared_kg),
            "gross_kg": fmt_kg(gross_kg),
            "tare_kg": fmt_kg(tare_kg),
        },
        if_match_version=if_match_version,
    )

    try:
        with transaction.atomic():
            set_local_lock_timeout()
            action_key, replay = reserve_action_key(
                plant=membership.plant,
                user=membership.user,
                key=idempotency_key,
                operation="RECEIPT_POSTED",
                fingerprint=fingerprint,
                request_id=request_id,
            )
            if replay is not None:
                fresh_replay = recheck_active_membership(membership)
                require_role(fresh_replay, [Role.STORES])
                return replay, status.HTTP_200_OK
            if action_key is None:
                raise RuntimeError("Idempotency reservation missing without replay payload.")

            line = (
                PurchaseOrderLine.objects.select_for_update(of=("self", "purchase_order"))
                .select_related("purchase_order", "purchase_order__buyer")
                .filter(pk=line_id, purchase_order__plant=membership.plant)
                .first()
            )
            if line is None:
                raise DomainError(
                    code="NOT_FOUND",
                    message="Resource not found.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

            fresh_membership = recheck_active_membership(membership)
            require_role(fresh_membership, [Role.STORES])
            po = line.purchase_order

            if fresh_membership.plant.organization.is_demo:
                from django.conf import settings as django_settings

                max_receipts = int(django_settings.ALLOYFLOW_DEMO_MAX_RECEIPTS_PER_WORKSPACE)
                if Receipt.objects.filter(plant=fresh_membership.plant).count() >= max_receipts:
                    raise DomainError(
                        code="RATE_LIMITED",
                        message=(
                            f"Demo workspace limit reached ({max_receipts} receipts). "
                            "Reset the demo to continue exploring."
                        ),
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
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
                    message="This purchase order is closed and cannot accept new receipts.",
                    status_code=status.HTTP_409_CONFLICT,
                )

            existing_ticket = (
                Receipt.objects.select_related("line__purchase_order")
                .filter(plant=fresh_membership.plant, ticket=ticket)
                .first()
            )
            if existing_ticket is not None:
                raise _duplicate_ticket_error(existing_ticket)

            if Receipt.objects.filter(line=line, challan=challan, lot=lot).exists():
                raise DomainError(
                    code="DUPLICATE_LOAD",
                    message="This challan and lot have already been recorded on this order.",
                    status_code=status.HTTP_409_CONFLICT,
                )

            before_totals = get_line_totals(line)
            net_kg = compute_net_kg(gross_kg, tare_kg)
            variance_kg = compute_variance_kg(net_kg, declared_kg)

            if net_kg > before_totals.receivable_kg:
                excess_kg = net_kg - before_totals.receivable_kg
                excess_fmt = fmt_kg(excess_kg)
                raise DomainError(
                    code="CAPACITY_EXCEEDED",
                    message=(
                        f"This load exceeds available capacity by {excess_fmt} kg. "
                        "No receipt was posted. Contact the buyer."
                    ),
                    status_code=status.HTTP_409_CONFLICT,
                    details={
                        "excess_kg": excess_fmt,
                        "receivable_kg": fmt_kg(before_totals.receivable_kg),
                        "pending_kg": fmt_kg(before_totals.pending_kg),
                        "current_version": line.version,
                    },
                )

            try:
                with transaction.atomic():
                    receipt = Receipt.objects.create(
                        line=line,
                        plant=fresh_membership.plant,
                        recorded_by=fresh_membership,
                        challan=challan,
                        ticket=ticket,
                        lot=lot,
                        declared_kg=declared_kg,
                        gross_kg=gross_kg,
                        tare_kg=tare_kg,
                        net_kg=net_kg,
                        variance_kg=variance_kg,
                    )
            except IntegrityError as err:
                existing_after = (
                    Receipt.objects.select_related("line__purchase_order")
                    .filter(plant=fresh_membership.plant, ticket=ticket)
                    .first()
                )
                if existing_after is not None:
                    raise _duplicate_ticket_error(existing_after) from err
                raise DomainError(
                    code="DUPLICATE_LOAD",
                    message="This challan and lot have already been recorded on this order.",
                    status_code=status.HTTP_409_CONFLICT,
                ) from err

            case_ids: list[str] = []
            if is_out_of_tolerance(variance_kg, declared_kg, line.tolerance_pct):
                case = DiscrepancyCase.objects.create(
                    receipt=receipt,
                    plant=fresh_membership.plant,
                    kind=CaseKind.WEIGHT,
                    affected_kg=variance_kg,
                    owner=po.buyer,
                    status=CaseStatus.OPEN,
                )
                case_ids.append(str(case.id))

            line.version += 1
            line.save(update_fields=["version"])

            after_totals = get_line_totals(line)
            append_audit_event(
                purchase_order=po,
                plant=fresh_membership.plant,
                version=line.version,
                action=AuditAction.RECEIPT_POSTED,
                reference=ticket,
                actor=fresh_membership,
                role=fresh_membership.role,
                request_id=request_id,
                before_quantities=before_totals.as_dict(),
                after_quantities=after_totals.as_dict(),
                related_case_ids=case_ids,
            )

            response_payload = {
                "resource_id": str(receipt.id),
                "order_id": str(po.id),
                "line_id": str(line.id),
                "net_kg": fmt_kg(net_kg),
                "variance_kg": fmt_kg(variance_kg),
                "case_ids": case_ids,
                "version": line.version,
                "replayed": False,
                "request_id": request_id,
            }
            finalize_action_key(
                action_key=action_key,
                outcome_id=receipt.id,
                order_id=po.id,
                committed_version=line.version,
                response_payload=response_payload,
            )
            return response_payload, status.HTTP_201_CREATED
    except DatabaseError as err:
        if is_lock_or_deadlock_error(err):
            raise service_busy_error() from err
        raise
