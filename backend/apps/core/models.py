"""Shared abstract model and idempotency action key storage."""

import uuid

from django.conf import settings
from django.db import models


class TimestampedUUIDModel(models.Model):
    """Abstract base with opaque UUID primary key and UTC creation time."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        abstract = True


class ActionKey(TimestampedUUIDModel):
    """Idempotency reservation and replay record scoped to (plant, user, key)."""

    plant = models.ForeignKey(
        "identity.Plant",
        on_delete=models.PROTECT,
        related_name="action_keys",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="action_keys",
    )
    key = models.CharField(max_length=128)
    operation = models.CharField(max_length=64)
    request_fingerprint = models.CharField(max_length=64)
    outcome_id = models.UUIDField(null=True, blank=True)
    order_id = models.UUIDField(null=True, blank=True)
    committed_version = models.PositiveIntegerField(null=True, blank=True)
    response_payload = models.JSONField(default=dict)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["plant", "user", "key"],
                name="core_actionkey_plant_user_key_uniq",
            ),
        ]
        indexes = [
            models.Index(fields=["plant", "created_at"], name="core_actionkey_plant_ts_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.operation}:{self.key}"
