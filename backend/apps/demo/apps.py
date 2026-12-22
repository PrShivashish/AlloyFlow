"""App configuration for isolated interactive demo workspaces."""

from django.apps import AppConfig


class DemoConfig(AppConfig):
    """Ephemeral demo provisioning, persona switching, and cleanup."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.demo"
