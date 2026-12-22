"""App configuration for reconciliation."""

from django.apps import AppConfig


class ReconciliationConfig(AppConfig):
    """Authoritative reconciliation ledger and discrepancy case workflow."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.reconciliation"
