"""Immutable weighbridge Receipt model."""

from decimal import Decimal

from django.db import models

from apps.core.models import TimestampedUUIDModel


class Receipt(TimestampedUUIDModel):
    """Measured weighbridge delivery receipt posted against a PO line."""

    line = models.ForeignKey(
        "purchasing.PurchaseOrderLine",
        on_delete=models.PROTECT,
        related_name="receipts",
    )
    plant = models.ForeignKey(
        "identity.Plant",
        on_delete=models.PROTECT,
        related_name="receipts",
    )
    recorded_by = models.ForeignKey(
        "identity.Membership",
        on_delete=models.PROTECT,
        related_name="recorded_receipts",
    )
    challan = models.CharField(max_length=48)
    ticket = models.CharField(max_length=48)
    lot = models.CharField(max_length=48)
    declared_kg = models.DecimalField(max_digits=15, decimal_places=3)
    gross_kg = models.DecimalField(max_digits=15, decimal_places=3)
    tare_kg = models.DecimalField(max_digits=15, decimal_places=3)
    net_kg = models.DecimalField(max_digits=15, decimal_places=3)
    variance_kg = models.DecimalField(max_digits=15, decimal_places=3)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["plant", "ticket"],
                name="receiving_receipt_plant_ticket_uniq",
            ),
            models.UniqueConstraint(
                fields=["line", "challan", "lot"],
                name="receiving_receipt_line_challan_lot_uniq",
            ),
            models.CheckConstraint(
                condition=models.Q(declared_kg__gt=Decimal("0.000")),
                name="receiving_receipt_declared_pos",
            ),
            models.CheckConstraint(
                condition=models.Q(gross_kg__gt=Decimal("0.000")),
                name="receiving_receipt_gross_pos",
            ),
            models.CheckConstraint(
                condition=models.Q(tare_kg__gt=Decimal("0.000")),
                name="receiving_receipt_tare_pos",
            ),
            models.CheckConstraint(
                condition=models.Q(gross_kg__gt=models.F("tare_kg")),
                name="receiving_receipt_gross_gt_tare",
            ),
            models.CheckConstraint(
                condition=models.Q(net_kg=models.F("gross_kg") - models.F("tare_kg")),
                name="receiving_receipt_net_calc",
            ),
            models.CheckConstraint(
                condition=models.Q(variance_kg=models.F("net_kg") - models.F("declared_kg")),
                name="receiving_receipt_var_calc",
            ),
        ]
        indexes = [
            models.Index(fields=["line", "created_at"], name="receiving_receipt_line_ts_idx"),
            models.Index(fields=["plant", "created_at"], name="receiving_receipt_plant_ts_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.ticket} ({self.challan}/{self.lot}: {self.net_kg} kg)"
