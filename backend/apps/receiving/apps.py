"""App configuration for receiving."""

from django.apps import AppConfig


class ReceivingConfig(AppConfig):
    """Weighbridge delivery receipt posting."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.receiving"
