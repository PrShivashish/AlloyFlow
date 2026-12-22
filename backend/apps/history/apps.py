"""App configuration for history."""

from django.apps import AppConfig


class HistoryConfig(AppConfig):
    """Append-only business audit trail."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.history"
