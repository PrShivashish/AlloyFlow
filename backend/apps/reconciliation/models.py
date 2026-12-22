"""DiscrepancyCase model for weight tolerance and quality rejection tracking."""

from decimal import Decimal

from django.db import models
from django.utils import timezone

from apps.core.models import TimestampedUUIDModel


class CaseKind(models.TextChoices):
    """Supported discrepancy case categories."""

    WEIGHT = "WEIGHT", "Weight variance"
    QUALITY = "QUALITY", "Quality rejection"


class CaseStatus(models.TextChoices):
    """Discrepancy case lifecycle state."""

    OPEN = "OPEN", "Open"
    RESOLVED = "RESOLVED", "Resolved"


class ResolutionOutcome(models.TextChoices):
    """Allowed buyer resolution outcomes (never alter quantities)."""

    EXPLAINED = "EXPLAINED", "Variance explained"
    REPLACED = "REPLACED", "Material replaced"
    SUPPLIER_CORRECTION = "SUPPLIER_CORRECTION", "Supplier correction confirmed"


VALID_RESOLUTION_OUTCOMES = [choice.value for choice in ResolutionOutcome]


class DiscrepancyCase(TimestampedUUIDModel):
    """Exception record automatically opened on out-of-tolerance receipt or QA rejection."""

    receipt = models.ForeignKey(
        "receiving.Receipt",
        on_delete=models.PROTECT,
        related_name="cases",
    )
    plant = models.ForeignKey(
        "identity.Plant",
        on_delete=models.PROTECT,
        related_name="discrepancy_cases",
    )
    kind = models.CharField(max_length=16, choices=CaseKind.choices)
    affected_kg = models.DecimalField(max_digits=15, decimal_places=3)
    owner = models.ForeignKey(
        "identity.Membership",
        on_delete=models.PROTECT,
        related_name="owned_cases",
    )
    status = models.CharField(
        max_length=16,
        choices=CaseStatus.choices,
        default=CaseStatus.OPEN,
    )
    opened_at = models.DateTimeField(default=timezone.now)
    outcome = models.CharField(
        max_length=32,
        choices=ResolutionOutcome.choices,
        blank=True,
        default="",
    )
    resolution_evidence_ref = models.CharField(max_length=48, blank=True, default="")
    resolution_note = models.TextField(max_length=500, blank=True, default="")
    resolver = models.ForeignKey(
        "identity.Membership",
        on_delete=models.PROTECT,
        related_name="resolved_cases",
        null=True,
        blank=True,
    )
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["receipt", "kind"],
                name="reconciliation_case_receipt_kind_uniq",
            ),
            models.CheckConstraint(
                condition=models.Q(kind__in=["WEIGHT", "QUALITY"]),
                name="reconciliation_case_kind_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(status__in=["OPEN", "RESOLVED"]),
                name="reconciliation_case_status_valid",
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(affected_kg__gt=Decimal("0.000"), kind="QUALITY")
                    | models.Q(
                        models.Q(affected_kg=Decimal("0.000"), _negated=True),
                        kind="WEIGHT",
                    )
                ),
                name="reconciliation_case_affected_kg_valid",
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(outcome="", status="OPEN")
                    | models.Q(outcome__in=VALID_RESOLUTION_OUTCOMES, status="RESOLVED")
                ),
                name="reconciliation_case_outcome_valid",
            ),
        ]
        indexes = [
            models.Index(fields=["owner", "status"], name="recon_case_owner_status_idx"),
            models.Index(fields=["plant", "status"], name="recon_case_plant_status_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.kind} case ({self.status}) on {self.receipt.ticket}"
