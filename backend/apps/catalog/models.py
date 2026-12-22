"""Supplier and Material master models scoped to a plant."""

from django.db import models

from apps.core.models import TimestampedUUIDModel


class Supplier(TimestampedUUIDModel):
    """Plant-scoped approved supplier record (seed/master data only in P0)."""

    plant = models.ForeignKey(
        "identity.Plant",
        on_delete=models.PROTECT,
        related_name="suppliers",
    )
    code = models.CharField(max_length=48)
    name = models.CharField(max_length=128)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["code"]
        constraints = [
            models.UniqueConstraint(
                fields=["plant", "code"],
                name="catalog_supplier_plant_code_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=["plant", "is_active"], name="catalog_supplier_active_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class Material(TimestampedUUIDModel):
    """Plant-scoped material grade and specification revision."""

    plant = models.ForeignKey(
        "identity.Plant",
        on_delete=models.PROTECT,
        related_name="materials",
    )
    code = models.CharField(max_length=48)
    name = models.CharField(max_length=128)
    grade = models.CharField(max_length=48)
    spec_ref = models.CharField(max_length=48)
    spec_revision = models.PositiveIntegerField(default=1)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["code"]
        constraints = [
            models.UniqueConstraint(
                fields=["plant", "code"],
                name="catalog_material_plant_code_uniq",
            ),
            models.CheckConstraint(
                condition=models.Q(spec_revision__gte=1),
                name="catalog_material_spec_rev_pos",
            ),
        ]
        indexes = [
            models.Index(fields=["plant", "is_active"], name="catalog_material_active_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.code} - {self.name} ({self.spec_ref} rev {self.spec_revision})"
