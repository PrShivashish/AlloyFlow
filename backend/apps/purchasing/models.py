"""PurchaseOrder and PurchaseOrderLine models with frozen commercial snapshot."""

from decimal import Decimal

from django.db import models

from apps.core.models import TimestampedUUIDModel


class POStatus(models.TextChoices):
    """Persisted purchase order lifecycle state."""

    OPEN = "OPEN", "Open"
    CLOSED = "CLOSED", "Closed"


class PurchaseOrder(TimestampedUUIDModel):
    """Plant-scoped purchase order issued by a buyer."""

    plant = models.ForeignKey(
        "identity.Plant",
        on_delete=models.PROTECT,
        related_name="purchase_orders",
    )
    number = models.CharField(max_length=48)
    supplier = models.ForeignKey(
        "catalog.Supplier",
        on_delete=models.PROTECT,
        related_name="purchase_orders",
    )
    buyer = models.ForeignKey(
        "identity.Membership",
        on_delete=models.PROTECT,
        related_name="issued_orders",
    )
    due_date = models.DateField()
    status = models.CharField(max_length=16, choices=POStatus.choices, default=POStatus.OPEN)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["plant", "number"],
                name="purchasing_po_plant_number_uniq",
            ),
            models.CheckConstraint(
                condition=models.Q(status__in=["OPEN", "CLOSED"]),
                name="purchasing_po_status_valid",
            ),
        ]
        indexes = [
            models.Index(fields=["plant", "status"], name="purchasing_po_plant_status_idx"),
            models.Index(fields=["-created_at", "-id"], name="purchasing_po_newest_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.number} ({self.status})"


class PurchaseOrderLine(TimestampedUUIDModel):
    """Single commercial line frozen at PO issuance; serves as the row-lock anchor."""

    purchase_order = models.OneToOneField(
        PurchaseOrder,
        on_delete=models.PROTECT,
        related_name="line",
    )
    material = models.ForeignKey(
        "catalog.Material",
        on_delete=models.PROTECT,
        related_name="order_lines",
    )
    material_name = models.CharField(max_length=128)
    grade = models.CharField(max_length=48)
    spec_ref = models.CharField(max_length=48)
    spec_revision = models.PositiveIntegerField()
    ordered_kg = models.DecimalField(max_digits=15, decimal_places=3)
    tolerance_pct = models.DecimalField(max_digits=5, decimal_places=2)
    version = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(ordered_kg__gt=Decimal("0.000")),
                name="purchasing_line_ordered_pos",
            ),
            models.CheckConstraint(
                condition=models.Q(
                    tolerance_pct__gte=Decimal("0.00"),
                    tolerance_pct__lte=Decimal("100.00"),
                ),
                name="purchasing_line_tol_range",
            ),
            models.CheckConstraint(
                condition=models.Q(version__gte=1),
                name="purchasing_line_version_pos",
            ),
            models.CheckConstraint(
                condition=models.Q(spec_revision__gte=1),
                name="purchasing_line_spec_rev_pos",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.purchase_order.number} line v{self.version}"
