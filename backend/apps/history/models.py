"""Append-only AuditEvent model enforced in ORM and PostgreSQL trigger."""

from django.db import models

from apps.core.models import TimestampedUUIDModel


class AuditAction(models.TextChoices):
    """Frozen audit event action enum."""

    PO_ISSUED = "PO_ISSUED", "Purchase order issued"
    RECEIPT_POSTED = "RECEIPT_POSTED", "Receipt posted"
    INSPECTION_RECORDED = "INSPECTION_RECORDED", "Inspection recorded"
    CASE_RESOLVED = "CASE_RESOLVED", "Discrepancy case resolved"
    PO_CLOSED = "PO_CLOSED", "Purchase order closed"


VALID_AUDIT_ACTIONS = [choice.value for choice in AuditAction]


class AuditEvent(TimestampedUUIDModel):
    """Immutable per-version event recorded atomically with every PO mutation."""

    purchase_order = models.ForeignKey(
        "purchasing.PurchaseOrder",
        on_delete=models.PROTECT,
        related_name="events",
    )
    plant = models.ForeignKey(
        "identity.Plant",
        on_delete=models.PROTECT,
        related_name="audit_events",
    )
    version = models.PositiveIntegerField()
    action = models.CharField(max_length=32, choices=AuditAction.choices)
    reference = models.CharField(max_length=48)
    actor = models.ForeignKey(
        "identity.Membership",
        on_delete=models.PROTECT,
        related_name="audit_events",
    )
    role = models.CharField(max_length=16)
    request_id = models.CharField(max_length=64)
    before_quantities = models.JSONField(default=dict)
    after_quantities = models.JSONField(default=dict)
    related_case_ids = models.JSONField(default=list)

    class Meta:
        ordering = ["version"]
        constraints = [
            models.UniqueConstraint(
                fields=["purchase_order", "version"],
                name="history_event_po_version_uniq",
            ),
            models.CheckConstraint(
                condition=models.Q(version__gte=1),
                name="history_event_version_pos",
            ),
            models.CheckConstraint(
                condition=models.Q(action__in=VALID_AUDIT_ACTIONS),
                name="history_event_action_valid",
            ),
            models.CheckConstraint(
                condition=models.Q(role__in=["BUYER", "STORES", "QA"]),
                name="history_event_role_valid",
            ),
        ]
        indexes = [
            models.Index(
                fields=["purchase_order", "version"],
                name="history_event_po_ver_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.purchase_order.number} v{self.version} {self.action}"

    def save(self, *args, **kwargs) -> None:
        if not self._state.adding:
            raise PermissionError("AuditEvent records are append-only and cannot be updated.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError("AuditEvent records are append-only and cannot be deleted.")
