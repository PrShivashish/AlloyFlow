"""App configuration for identity."""

from django.apps import AppConfig


class IdentityConfig(AppConfig):
    """Identity and plant-scoped membership."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.identity"
