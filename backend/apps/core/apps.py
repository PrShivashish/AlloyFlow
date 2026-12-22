"""App configuration for core."""

from django.apps import AppConfig


class CoreConfig(AppConfig):
    """Core shared utilities and idempotency persistence."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.core"
