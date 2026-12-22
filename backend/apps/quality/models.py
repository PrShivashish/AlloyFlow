"""Single immutable QA Inspection model per receipt."""

from decimal import Decimal

from django.db import models

from apps.core.models import TimestampedUUIDModel


class RejectionCode(models.TextChoices):
    """Frozen rejection reason codes for partial or full QA rejections."""

    MIXED_MATERIAL = "MIXED_MATERIAL", "Segregated mixed material"
    OFF_GRADE = "OFF_GRADE", "Off-grade material"
    CONTAMINATION = "CONTAMINATION", "Contamination detected"
    SPEC_MISMATCH = "SPEC_MISMATCH", "Specification mismatch"
    DAMAGED = "DAMAGED", "Damaged material"
    OTHER = "OTHER", "Other quality issue"


VALID_REJECTION_CODES = [choice.value for choice in RejectionCode]


class Inspection(TimestampedUUIDModel):
    """Single immutable QA disposition for a weighbridge receipt."""

    receipt = models.OneToOneField(
        "receiving.Receipt",
        on_delete=models.PROTECT,
        related_name="inspection",
    )
    plant = models.ForeignKey(
        "identity.Plant",
        on_delete=models.PROTECT,
        related_name="inspections",
    )
    inspector = models.ForeignKey(
        "identity.Membership",
        on_delete=models.PROTECT,
        related_name="inspections",
    )
    evidence_ref = models.CharField(max_length=48)
    accepted_kg = models.DecimalField(max_digits=15, decimal_places=3)
    rejected_kg = models.DecimalField(max_digits=15, decimal_places=3)
    rejection_code = models.CharField(
        max_length=32,
        choices=RejectionCode.choices,
        blank=True,
        default="",
    )
    note = models.TextField(max_length=500, blank=True, default="")

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(accepted_kg__gte=Decimal("0.000")),
                name="quality_insp_accepted_nonneg",
            ),
            models.CheckConstraint(
                condition=models.Q(rejected_kg__gte=Decimal("0.000")),
                name="quality_insp_rejected_nonneg",
            ),
            models.CheckConstraint(
                condition=(
                    models.Q(rejected_kg=Decimal("0.000"), rejection_code="")
                    | (
                        models.Q(rejected_kg__gt=Decimal("0.000"))
                        & models.Q(rejection_code__in=VALID_REJECTION_CODES)
                    )
                ),
                name="quality_insp_rej_code_rule",
            ),
        ]
        indexes = [
            models.Index(fields=["plant", "created_at"], name="quality_insp_plant_ts_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.evidence_ref} (A={self.accepted_kg}, J={self.rejected_kg})"
