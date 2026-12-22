"""Atomic QA inspection recording service (QA role only)."""

import uuid
from typing import Any

from django.db import DatabaseError, IntegrityError, transaction
from rest_framework import status

from apps.core.domain import (
    fmt_kg,
    normalize_ref,
    parse_decimal_kg,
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
from apps.receiving.models import Receipt
from apps.reconciliation.domain import REJECTION_CODES, compute_receipt_result
from apps.reconciliation.models import CaseKind, CaseStatus, DiscrepancyCase
from apps.reconciliation.selectors import build_stale_version_details, get_line_totals

from .models import Inspection

INSPECTION_FIELDS = frozenset({"evidence_ref", "accepted_kg", "rejection_code", "note"})


def record_inspection(
    *,
    membership: Membership,
    receipt_id: uuid.UUID,
    raw_data: Any,
    idempotency_key: str,
    if_match_version: int,
    request_id: str,
) -> tuple[dict[str, Any], int]:
    """Record a single immutable QA inspection under line row-lock."""
    require_role(membership, [Role.QA])
    data = reject_unknown_fields(raw_data, INSPECTION_FIELDS)

    evidence_ref = normalize_ref(data.get("evidence_ref"), field_name="evidence_ref")
    accepted_kg = parse_decimal_kg(
        data.get("accepted_kg"),
        field_name="accepted_kg",
        allow_zero=True,
    )

    raw_rej_code = data.get("rejection_code")
    if raw_rej_code is None or (isinstance(raw_rej_code, str) and not raw_rej_code.strip()):
        rejection_code = ""
    elif isinstance(raw_rej_code, str):
        rejection_code = raw_rej_code.strip().upper()
        if rejection_code not in REJECTION_CODES:
            raise DomainError(
                code="INVALID_FIELD",
                message="Invalid rejection_code.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={"rejection_code": ["Select a valid rejection reason code."]},
            )
    else:
        raise DomainError(
            code="INVALID_FIELD",
            message="rejection_code must be a string or null.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"rejection_code": ["Select a valid rejection reason code."]},
        )

    note = validate_plain_note(
        data.get("note"),
        field_name="note",
        required=False,
        max_length=500,
    )

    receipt_lookup = (
        Receipt.objects.select_related("line__purchase_order")
        .filter(pk=receipt_id, plant=membership.plant)
        .first()
    )
    if receipt_lookup is None:
        raise DomainError(
            code="NOT_FOUND",
            message="Resource not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    fingerprint = canonical_fingerprint(
        operation="INSPECTION_RECORDED",
        target_id=receipt_id,
        payload={
            "evidence_ref": evidence_ref,
            "accepted_kg": fmt_kg(accepted_kg),
            "rejection_code": rejection_code,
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
                operation="INSPECTION_RECORDED",
                fingerprint=fingerprint,
                request_id=request_id,
            )
            if replay is not None:
                fresh_replay = recheck_active_membership(membership)
                require_role(fresh_replay, [Role.QA])
                return replay, status.HTTP_200_OK
            if action_key is None:
                raise RuntimeError("Idempotency reservation missing without replay payload.")

            line = (
                PurchaseOrderLine.objects.select_for_update(of=("self", "purchase_order"))
                .select_related("purchase_order", "purchase_order__buyer")
                .filter(pk=receipt_lookup.line_id, purchase_order__plant=membership.plant)
                .first()
            )
            if line is None:
                raise DomainError(
                    code="NOT_FOUND",
                    message="Resource not found.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

            fresh_membership = recheck_active_membership(membership)
            require_role(fresh_membership, [Role.QA])
            po = line.purchase_order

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
                    message="This purchase order is closed and cannot be inspected.",
                    status_code=status.HTTP_409_CONFLICT,
                )

            receipt = Receipt.objects.filter(
                pk=receipt_id,
                line=line,
                plant=fresh_membership.plant,
            ).first()
            if receipt is None:
                raise DomainError(
                    code="NOT_FOUND",
                    message="Resource not found.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )

            if Inspection.objects.filter(receipt=receipt).exists():
                raise DomainError(
                    code="ALREADY_INSPECTED",
                    message="This receipt has already been inspected.",
                    status_code=status.HTTP_409_CONFLICT,
                )

            if accepted_kg > receipt.net_kg:
                raise DomainError(
                    code="INVALID_FIELD",
                    message="accepted_kg cannot exceed the receipt net weight.",
                    status_code=status.HTTP_400_BAD_REQUEST,
                    field_errors={
                        "accepted_kg": [f"Must be between 0.000 and {fmt_kg(receipt.net_kg)} kg."]
                    },
                )

            rejected_kg = receipt.net_kg - accepted_kg
            if rejected_kg > 0:
                field_errors: dict[str, list[str]] = {}
                if not rejection_code:
                    field_errors["rejection_code"] = [
                        "Select a rejection reason when part of the load is rejected."
                    ]
                if not note:
                    field_errors["note"] = [
                        "Provide a brief inspection note for rejected material."
                    ]
                if field_errors:
                    raise DomainError(
                        code="INVALID_FIELD",
                        message="Rejection code and note are required when rejecting material.",
                        status_code=status.HTTP_400_BAD_REQUEST,
                        field_errors=field_errors,
                    )
            elif rejection_code:
                raise DomainError(
                    code="INVALID_FIELD",
                    message="Omit rejection_code when the full load is accepted.",
                    status_code=status.HTTP_400_BAD_REQUEST,
                    field_errors={
                        "rejection_code": [
                            "Must be empty when accepted_kg equals net weight."
                        ]
                    },
                )

            before_totals = get_line_totals(line)

            try:
                with transaction.atomic():
                    inspection = Inspection.objects.create(
                        receipt=receipt,
                        plant=fresh_membership.plant,
                        inspector=fresh_membership,
                        evidence_ref=evidence_ref,
                        accepted_kg=accepted_kg,
                        rejected_kg=rejected_kg,
                        rejection_code=rejection_code,
                        note=note,
                    )
            except IntegrityError as err:
                raise DomainError(
                    code="ALREADY_INSPECTED",
                    message="This receipt has already been inspected.",
                    status_code=status.HTTP_409_CONFLICT,
                ) from err

            case_ids: list[str] = []
            if rejected_kg > 0:
                case = DiscrepancyCase.objects.create(
                    receipt=receipt,
                    plant=fresh_membership.plant,
                    kind=CaseKind.QUALITY,
                    affected_kg=rejected_kg,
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
                action=AuditAction.INSPECTION_RECORDED,
                reference=evidence_ref,
                actor=fresh_membership,
                role=fresh_membership.role,
                request_id=request_id,
                before_quantities=before_totals.as_dict(),
                after_quantities=after_totals.as_dict(),
                related_case_ids=case_ids,
            )

            result_code = compute_receipt_result(accepted_kg, rejected_kg)
            response_payload = {
                "resource_id": str(inspection.id),
                "order_id": str(po.id),
                "receipt_id": str(receipt.id),
                "result": result_code,
                "accepted_kg": fmt_kg(accepted_kg),
                "rejected_kg": fmt_kg(rejected_kg),
                "case_ids": case_ids,
                "version": line.version,
                "replayed": False,
                "request_id": request_id,
            }
            finalize_action_key(
                action_key=action_key,
                outcome_id=inspection.id,
                order_id=po.id,
                committed_version=line.version,
                response_payload=response_payload,
            )
            return response_payload, status.HTTP_201_CREATED
    except DatabaseError as err:
        if is_lock_or_deadlock_error(err):
            raise service_busy_error() from err
        raise
