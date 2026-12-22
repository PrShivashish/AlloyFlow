"""Authoritative read selectors for PO ledgers, case counts, and detail payloads."""

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from django.db.models import Count, Q

from apps.core.domain import fmt_kg, fmt_pct
from apps.identity.models import Membership
from apps.purchasing.models import PurchaseOrder, PurchaseOrderLine
from apps.receiving.models import Receipt

from .domain import (
    LedgerTotals,
    compute_closure_blockers,
    compute_ledger_totals,
    derive_progress,
)
from .models import CaseKind, CaseStatus, DiscrepancyCase


def fmt_utc(dt: datetime | None) -> str | None:
    """Format a datetime as ISO-8601 UTC string ending in 'Z'."""
    if dt is None:
        return None
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def get_line_totals_map(
    ordered_by_line: dict[uuid.UUID, Decimal],
) -> dict[uuid.UUID, LedgerTotals]:
    """Batch-compute ledger totals for PO lines without joining DiscrepancyCase."""
    if not ordered_by_line:
        return {}

    grouped: dict[uuid.UUID, list[tuple[Decimal, Decimal | None, Decimal | None]]] = {
        line_id: [] for line_id in ordered_by_line
    }
    # Strictly Receipt LEFT OUTER JOIN Inspection (1:0..1) — NEVER join cases here!
    rows = Receipt.objects.filter(line_id__in=ordered_by_line.keys()).values_list(
        "line_id",
        "net_kg",
        "inspection__accepted_kg",
        "inspection__rejected_kg",
    )
    for line_id, net_kg, acc_kg, rej_kg in rows:
        grouped[line_id].append((net_kg, acc_kg, rej_kg))

    return {
        line_id: compute_ledger_totals(ordered_kg, grouped[line_id])
        for line_id, ordered_kg in ordered_by_line.items()
    }


def get_line_totals(line: PurchaseOrderLine) -> LedgerTotals:
    """Compute exact ledger totals for a single PO line."""
    return get_line_totals_map({line.id: line.ordered_kg})[line.id]


def get_case_counts_map(line_ids: list[uuid.UUID]) -> dict[uuid.UUID, tuple[int, int]]:
    """Batch-compute (open_case_count, total_case_count) per line ID."""
    counts: dict[uuid.UUID, tuple[int, int]] = {line_id: (0, 0) for line_id in line_ids}
    if not line_ids:
        return counts
    rows = (
        DiscrepancyCase.objects.filter(receipt__line_id__in=line_ids)
        .values("receipt__line_id")
        .annotate(
            total=Count("id"),
            open_count=Count("id", filter=Q(status=CaseStatus.OPEN)),
        )
    )
    for row in rows:
        counts[row["receipt__line_id"]] = (row["open_count"], row["total"])
    return counts


def get_case_counts(line_id: uuid.UUID) -> tuple[int, int]:
    """Return (open_case_count, total_case_count) for a single line ID."""
    return get_case_counts_map([line_id])[line_id]


def build_stale_version_details(line: PurchaseOrderLine) -> dict[str, Any]:
    """Build authorized current balance details for 412 STALE_VERSION responses."""
    totals = get_line_totals(line)
    open_count, _ = get_case_counts(line.id)
    return {
        "current_version": line.version,
        "ordered_kg": fmt_kg(totals.ordered_kg),
        "accepted_kg": fmt_kg(totals.accepted_kg),
        "pending_kg": fmt_kg(totals.pending_kg),
        "rejected_kg": fmt_kg(totals.rejected_kg),
        "outstanding_kg": fmt_kg(totals.outstanding_kg),
        "receivable_kg": fmt_kg(totals.receivable_kg),
        "open_case_count": open_count,
    }


def get_order_detail_payload(po: PurchaseOrder, membership: Membership) -> dict[str, Any]:
    """Assemble full frozen v1 detail response for GET /api/v1/orders/{id}/."""
    line = po.line
    totals = get_line_totals(line)
    open_case_count, total_case_count = get_case_counts(line.id)
    out_of_tolerance_count = DiscrepancyCase.objects.filter(
        receipt__line_id=line.id,
        kind=CaseKind.WEIGHT,
    ).count()

    is_issuer = po.buyer_id == membership.id
    is_open = po.status == "OPEN"

    progress = derive_progress(
        status=po.status,
        ordered_kg=totals.ordered_kg,
        received_kg=totals.received_kg,
        accepted_kg=totals.accepted_kg,
        pending_kg=totals.pending_kg,
    )
    blockers = compute_closure_blockers(
        status=po.status,
        is_issuer=is_issuer,
        ordered_kg=totals.ordered_kg,
        accepted_kg=totals.accepted_kg,
        pending_kg=totals.pending_kg,
        open_case_count=open_case_count,
    )

    return {
        "id": str(po.id),
        "line_id": str(line.id),
        "number": po.number,
        "supplier": {
            "id": str(po.supplier.id),
            "code": po.supplier.code,
            "name": po.supplier.name,
        },
        "material": {
            "id": str(line.material_id),
            "code": line.material.code,
            "name": line.material_name,
            "grade": line.grade,
            "spec_ref": line.spec_ref,
            "spec_revision": line.spec_revision,
        },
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
        "receipt_count": totals.receipt_count,
        "inspected_receipt_count": totals.inspected_receipt_count,
        "out_of_tolerance_count": out_of_tolerance_count,
        "version": line.version,
        "issuer_id": str(po.buyer_id),
        "issuer_label": po.buyer.display_name,
        "is_issuer": is_issuer,
        "closed_at": fmt_utc(po.closed_at),
        "created_at": fmt_utc(po.created_at),
        "blockers": blockers,
        "allowed_actions": {
            "can_post_receipt": (
                is_open and membership.role == "STORES" and totals.receivable_kg > 0
            ),
            "can_inspect_receipt": is_open and membership.role == "QA" and totals.pending_kg > 0,
            "can_resolve_case": is_open and is_issuer and open_case_count > 0,
            "can_close_order": (
                is_open
                and is_issuer
                and totals.accepted_kg == totals.ordered_kg
                and totals.pending_kg == 0
                and open_case_count == 0
            ),
        },
        "links": {
            "receipts": f"/api/v1/orders/{po.id}/receipts/",
            "cases": f"/api/v1/orders/{po.id}/cases/",
            "events": f"/api/v1/orders/{po.id}/events/",
        },
    }
