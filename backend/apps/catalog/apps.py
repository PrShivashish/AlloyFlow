"""App configuration for catalog."""

from django.apps import AppConfig


class CatalogConfig(AppConfig):
    """Plant-scoped suppliers and material specifications."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.catalog"
