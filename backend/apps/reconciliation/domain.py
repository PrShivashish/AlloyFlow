"""Pure-Python authoritative Decimal reconciliation math (no floats anywhere)."""

from collections.abc import Iterable
from dataclasses import dataclass
from decimal import ROUND_DOWN, Decimal

from apps.core.domain import fmt_kg, fmt_kg_display

ZERO_KG = Decimal("0.000")
HUNDRED = Decimal("100")

REJECTION_CODES: dict[str, str] = {
    "MIXED_MATERIAL": "Segregated mixed material",
    "OFF_GRADE": "Off-grade material",
    "CONTAMINATION": "Contamination detected",
    "SPEC_MISMATCH": "Specification mismatch",
    "DAMAGED": "Damaged material",
    "OTHER": "Other quality issue",
}

RESOLUTION_OUTCOMES: dict[str, str] = {
    "EXPLAINED": "Variance explained",
    "REPLACED": "Material replaced",
    "SUPPLIER_CORRECTION": "Supplier correction confirmed",
}


@dataclass(frozen=True)
class LedgerTotals:
    """Immutable snapshot of a PO line's derived mass ledger."""

    ordered_kg: Decimal
    received_kg: Decimal
    accepted_kg: Decimal
    rejected_kg: Decimal
    pending_kg: Decimal
    outstanding_kg: Decimal
    receivable_kg: Decimal
    receipt_count: int
    inspected_receipt_count: int

    def as_dict(self) -> dict[str, str]:
        """Serialize quantity balances as exact 3-decimal strings."""
        return {
            "received_kg": fmt_kg(self.received_kg),
            "accepted_kg": fmt_kg(self.accepted_kg),
            "rejected_kg": fmt_kg(self.rejected_kg),
            "pending_kg": fmt_kg(self.pending_kg),
            "outstanding_kg": fmt_kg(self.outstanding_kg),
            "receivable_kg": fmt_kg(self.receivable_kg),
        }


def compute_net_kg(gross_kg: Decimal, tare_kg: Decimal) -> Decimal:
    """Net N = G - T."""
    return (gross_kg - tare_kg).quantize(ZERO_KG)


def compute_variance_kg(net_kg: Decimal, declared_kg: Decimal) -> Decimal:
    """Signed variance V = N - D (negative is short against delivery note)."""
    return (net_kg - declared_kg).quantize(ZERO_KG)


def compute_allowed_variance_kg(declared_kg: Decimal, tolerance_pct: Decimal) -> Decimal:
    """Display-safe lower-bound tolerance allowance (never used for the pass/fail check)."""
    raw = (declared_kg * tolerance_pct) / HUNDRED
    return raw.quantize(ZERO_KG, rounding=ROUND_DOWN)


def is_out_of_tolerance(variance_kg: Decimal, declared_kg: Decimal, tolerance_pct: Decimal) -> bool:
    """Exact unrounded tolerance check: abs(V) * 100 > D * p. Equality is inside tolerance."""
    return abs(variance_kg) * HUNDRED > declared_kg * tolerance_pct


def compute_receipt_result(accepted_kg: Decimal, rejected_kg: Decimal) -> str:
    """Derive receipt result from inspection split."""
    if rejected_kg == ZERO_KG:
        return "ACCEPTED"
    if accepted_kg == ZERO_KG:
        return "REJECTED"
    return "MIXED"


def compute_ledger_totals(
    ordered_kg: Decimal,
    receipts: Iterable[tuple[Decimal, Decimal | None, Decimal | None]],
) -> LedgerTotals:
    """Compute exact PO line totals from (net_kg, accepted_kg_or_none, rejected_kg_or_none).

    Enforces mass conservation R == A + J + H.
    """
    received = ZERO_KG
    accepted = ZERO_KG
    rejected = ZERO_KG
    pending = ZERO_KG
    receipt_count = 0
    inspected_count = 0

    for net_kg, acc_kg, rej_kg in receipts:
        receipt_count += 1
        received += net_kg
        if acc_kg is None or rej_kg is None:
            pending += net_kg
        else:
            if acc_kg < ZERO_KG or rej_kg < ZERO_KG or acc_kg + rej_kg != net_kg:
                raise ValueError("Mass conservation violation on receipt inspection split.")
            inspected_count += 1
            accepted += acc_kg
            rejected += rej_kg

    if received != accepted + rejected + pending:
        raise ValueError("Mass conservation violation: R != A + J + H.")

    outstanding = ordered_kg - accepted
    receivable = ordered_kg - accepted - pending

    return LedgerTotals(
        ordered_kg=ordered_kg.quantize(ZERO_KG),
        received_kg=received.quantize(ZERO_KG),
        accepted_kg=accepted.quantize(ZERO_KG),
        rejected_kg=rejected.quantize(ZERO_KG),
        pending_kg=pending.quantize(ZERO_KG),
        outstanding_kg=outstanding.quantize(ZERO_KG),
        receivable_kg=receivable.quantize(ZERO_KG),
        receipt_count=receipt_count,
        inspected_receipt_count=inspected_count,
    )


def derive_progress(
    *,
    status: str,
    ordered_kg: Decimal,
    received_kg: Decimal,
    accepted_kg: Decimal,
    pending_kg: Decimal,
) -> str:
    """Derive display progress state (CLOSED > INSPECTION_PENDING > partial/fulfilled)."""
    if status == "CLOSED":
        return "CLOSED"
    if pending_kg > ZERO_KG:
        return "INSPECTION_PENDING"
    # A fully rejected load leaves the buyer waiting for a replacement.
    if received_kg == ZERO_KG or accepted_kg == ZERO_KG:
        return "AWAITING_RECEIPT"
    if accepted_kg == ordered_kg:
        return "FULFILLED"
    return "PARTIALLY_ACCEPTED"


def derive_next_action(
    *,
    status: str,
    ordered_kg: Decimal,
    received_kg: Decimal,
    accepted_kg: Decimal,
    rejected_kg: Decimal,
    pending_kg: Decimal,
    open_case_count: int,
) -> str:
    """Return short queue hint describing the next workflow step."""
    if status == "CLOSED":
        return "Order closed"
    if pending_kg > ZERO_KG:
        return "Inspect pending load"
    if received_kg == ZERO_KG:
        return "Awaiting first receipt"
    if accepted_kg < ordered_kg:
        return "Awaiting replacement load" if rejected_kg > ZERO_KG else "Awaiting remaining load"
    if open_case_count > 0:
        return "Resolve open cases"
    return "Ready to close"


def compute_closure_blockers(
    *,
    status: str,
    is_issuer: bool,
    ordered_kg: Decimal,
    accepted_kg: Decimal,
    pending_kg: Decimal,
    open_case_count: int,
) -> list[str]:
    """Return human-readable reasons preventing PO closure."""
    if status == "CLOSED":
        return ["This purchase order is already closed."]

    blockers: list[str] = []
    if accepted_kg != ordered_kg:
        outstanding = ordered_kg - accepted_kg
        blockers.append(
            f"Accepted quantity is {fmt_kg_display(accepted_kg)} kg; "
            f"{fmt_kg_display(outstanding)} kg remains outstanding."
        )
    if pending_kg > ZERO_KG:
        blockers.append(f"{fmt_kg_display(pending_kg)} kg is still pending QA inspection.")
    if open_case_count == 1:
        blockers.append("1 discrepancy case remains open.")
    elif open_case_count > 1:
        blockers.append(f"{open_case_count} discrepancy cases remain open.")
    if not is_issuer:
        blockers.append("Only the issuing buyer can close this purchase order.")
    return blockers


def format_weight_case_label(variance_kg: Decimal) -> str:
    """Format human label for a weight tolerance discrepancy case."""
    magnitude = fmt_kg(abs(variance_kg))
    if variance_kg < ZERO_KG:
        return f"Weight short by {magnitude} kg"
    return f"Weight over by {magnitude} kg"


def format_quality_case_label(rejection_code: str, rejected_kg: Decimal) -> str:
    """Format human label for a quality rejection discrepancy case."""
    code_label = REJECTION_CODES.get(rejection_code, rejection_code or "Quality rejection")
    return f"{code_label}: {fmt_kg(rejected_kg)} kg"
