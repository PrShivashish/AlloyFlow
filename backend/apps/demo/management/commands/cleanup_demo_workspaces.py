"""Management command to deactivate expired demo workspaces while preserving AuditEvents."""

from django.core.management.base import BaseCommand

from apps.demo.services import cleanup_expired_demo_workspaces


class Command(BaseCommand):
    """Mark expired active DemoWorkspace rows inactive and deactivate their demo users."""

    help = "Deactivate expired interactive demo workspaces (--dry-run default, --apply to mutate)."

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Apply deactivation changes instead of running in dry-run mode.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report expired demo workspaces without modifying the database (default).",
        )

    def handle(self, *args, **options) -> None:
        del args
        apply_changes = bool(options.get("apply")) and not bool(options.get("dry_run"))
        count = cleanup_expired_demo_workspaces(dry_run=not apply_changes)
        mode = "APPLIED" if apply_changes else "DRY-RUN"
        self.stdout.write(f"[{mode}] Expired demo workspaces targeted: {count}")
