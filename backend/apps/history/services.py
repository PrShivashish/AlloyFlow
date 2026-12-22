"""Helper service for appending immutable AuditEvent rows."""

import uuid
from typing import Any

from .models import AuditEvent


def append_audit_event(
    *,
    purchase_order: Any,
    plant: Any,
    version: int,
    action: str,
    reference: str,
    actor: Any,
    role: str,
    request_id: str,
    before_quantities: dict[str, str],
    after_quantities: dict[str, str],
    related_case_ids: list[uuid.UUID] | list[str] | None = None,
) -> AuditEvent:
    """Append a single immutable versioned AuditEvent inside the active transaction."""
    case_id_strings = [str(cid) for cid in (related_case_ids or [])]
    return AuditEvent.objects.create(
        purchase_order=purchase_order,
        plant=plant,
        version=version,
        action=action,
        reference=reference,
        actor=actor,
        role=role,
        request_id=request_id,
        before_quantities=before_quantities,
        after_quantities=after_quantities,
        related_case_ids=case_id_strings,
    )
