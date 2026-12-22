"""App configuration for quality."""

from django.apps import AppConfig


class QualityConfig(AppConfig):
    """QA receipt inspection decisions."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.quality"
