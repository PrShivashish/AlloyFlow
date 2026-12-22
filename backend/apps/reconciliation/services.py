"""Atomic discrepancy case resolution service (issuing buyer only, no mass change)."""

import uuid
from typing import Any

from django.db import DatabaseError, transaction
from django.utils import timezone
from rest_framework import status

from apps.core.domain import (
    normalize_ref,
    reject_unknown_fields,
    validate_plain_note,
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

from .domain import RESOLUTION_OUTCOMES
from .models import CaseStatus, DiscrepancyCase
from .selectors import build_stale_version_details, get_line_totals

RESOLVE_FIELDS = frozenset({"outcome", "evidence_ref", "note"})


def resolve_case(
    *,
    membership: Membership,
    case_id: uuid.UUID,
    raw_data: Any,
    idempotency_key: str,
    if_match_version: int,
    request_id: str,
) -> tuple[dict[str, Any], int]:
    """Resolve an OPEN discrepancy case with outcome, evidence reference, and note."""
    require_role(membership, [Role.BUYER])
    data = reject_unknown_fields(raw_data, RESOLVE_FIELDS)

    outcome_raw = data.get("outcome")
    if not isinstance(outcome_raw, str) or outcome_raw.strip().upper() not in RESOLUTION_OUTCOMES:
        raise DomainError(
            code="INVALID_FIELD",
            message="outcome must be EXPLAINED, REPLACED, or SUPPLIER_CORRECTION.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"outcome": ["Choose a valid resolution outcome."]},
        )
    outcome = outcome_raw.strip().upper()
    evidence_ref = normalize_ref(data.get("evidence_ref"), field_name="evidence_ref")
    note = validate_plain_note(data.get("note"), field_name="note", required=True, max_length=500)

    case_lookup = (
        DiscrepancyCase.objects.select_related("receipt__line__purchase_order")
        .filter(pk=case_id, plant=membership.plant)
        .first()
    )
    if case_lookup is None:
        raise DomainError(
            code="NOT_FOUND",
            message="Resource not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if (
        case_lookup.owner_id != membership.id
        or case_lookup.receipt.line.purchase_order.buyer_id != membership.id
    ):
        raise DomainError(
            code="ROLE_DENIED",
            message="Only the issuing buyer can resolve this discrepancy case.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    fingerprint = canonical_fingerprint(
        operation="CASE_RESOLVED",
        target_id=case_id,
        payload={
            "outcome": outcome,
            "evidence_ref": evidence_ref,
            "note": note,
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
                operation="CASE_RESOLVED",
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
                .filter(pk=case_lookup.receipt.line_id, purchase_order__plant=membership.plant)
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
                    message="Only the issuing buyer can resolve this discrepancy case.",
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
                    message="This purchase order is closed and cannot be modified.",
                    status_code=status.HTTP_409_CONFLICT,
                )

            case = (
                DiscrepancyCase.objects.select_for_update()
                .filter(pk=case_id, plant=fresh_membership.plant)
                .first()
            )
            if case is None:
                raise DomainError(
                    code="NOT_FOUND",
                    message="Resource not found.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
            if case.owner_id != fresh_membership.id:
                raise DomainError(
                    code="ROLE_DENIED",
                    message="Only the issuing buyer can resolve this discrepancy case.",
                    status_code=status.HTTP_403_FORBIDDEN,
                )
            if case.status != CaseStatus.OPEN:
                raise DomainError(
                    code="ALREADY_RESOLVED",
                    message="This discrepancy case has already been resolved.",
                    status_code=status.HTTP_409_CONFLICT,
                )

            totals = get_line_totals(line)
            quantities = totals.as_dict()

            case.status = CaseStatus.RESOLVED
            case.outcome = outcome
            case.resolution_evidence_ref = evidence_ref
            case.resolution_note = note
            case.resolver = fresh_membership
            case.resolved_at = timezone.now()
            case.save(
                update_fields=[
                    "status",
                    "outcome",
                    "resolution_evidence_ref",
                    "resolution_note",
                    "resolver",
                    "resolved_at",
                ]
            )

            line.version += 1
            line.save(update_fields=["version"])

            append_audit_event(
                purchase_order=po,
                plant=fresh_membership.plant,
                version=line.version,
                action=AuditAction.CASE_RESOLVED,
                reference=evidence_ref,
                actor=fresh_membership,
                role=fresh_membership.role,
                request_id=request_id,
                before_quantities=quantities,
                after_quantities=quantities,
                related_case_ids=[case.id],
            )

            response_payload = {
                "resource_id": str(case.id),
                "order_id": str(po.id),
                "status": CaseStatus.RESOLVED,
                "version": line.version,
                "replayed": False,
                "request_id": request_id,
            }
            finalize_action_key(
                action_key=action_key,
                outcome_id=case.id,
                order_id=po.id,
                committed_version=line.version,
                response_payload=response_payload,
            )
            return response_payload, status.HTTP_200_OK
    except DatabaseError as err:
        if is_lock_or_deadlock_error(err):
            raise service_busy_error() from err
        raise
