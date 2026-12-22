"""Idempotent local-only synthetic demo seed command for AlloyFlow."""

import os
import secrets
from datetime import date
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.catalog.models import Material, Supplier
from apps.history.models import AuditAction, AuditEvent
from apps.identity.models import Membership, Organization, Plant, Role
from apps.purchasing.models import POStatus, PurchaseOrder, PurchaseOrderLine

DEMO_USERS = (
    ("EAST", "east.buyer1", "Priya Nair (Buyer)", Role.BUYER),
    ("EAST", "east.buyer2", "Vikram Joshi (Buyer)", Role.BUYER),
    ("EAST", "east.stores1", "Rohan Verma (Stores)", Role.STORES),
    ("EAST", "east.qa1", "Meera Iyer (QA)", Role.QA),
    ("WEST", "west.buyer1", "Ananya Rao (Buyer)", Role.BUYER),
    ("WEST", "west.stores1", "Karan Singh (Stores)", Role.STORES),
    ("WEST", "west.qa1", "Divya Menon (QA)", Role.QA),
)


class Command(BaseCommand):
    """Seed synthetic demo organizations, plants, users, suppliers, materials, and baseline PO."""

    help = (
        "Idempotently seed synthetic local demo data "
        "(refuses to run under production settings)."
    )

    def add_arguments(self, parser) -> None:
        parser.add_argument(
            "--no-sample-orders",
            action="store_true",
            help="Skip creating the baseline AF-1001 open sample purchase order.",
        )

    def handle(self, *args, **options) -> None:
        settings_mod = getattr(settings, "SETTINGS_MODULE", "")
        allowed_settings = {"config.settings.demo", "config.settings.test"}
        if settings_mod not in allowed_settings:
            raise CommandError(
                "seed_demo only runs under explicitly allowed synthetic settings "
                f"({', '.join(sorted(allowed_settings))})."
            )

        env_password = os.environ.get("ALLOYFLOW_DEMO_PASSWORD", "").strip()
        generated = False
        if not env_password or env_password.startswith("REPLACE_WITH_"):
            demo_password = secrets.token_urlsafe(14)
            generated = True
        else:
            if len(env_password) < 12:
                raise CommandError("ALLOYFLOW_DEMO_PASSWORD must be at least 12 characters.")
            demo_password = env_password

        user_model = get_user_model()
        with transaction.atomic():
            org_a, _ = Organization.objects.get_or_create(name="AlloyFlow Demo Org A")
            org_b, _ = Organization.objects.get_or_create(name="AlloyFlow Demo Org B")

            plant_east, _ = Plant.objects.update_or_create(
                code="EAST",
                defaults={
                    "organization": org_a,
                    "name": "East Foundry",
                    "timezone": "Asia/Kolkata",
                },
            )
            plant_west, _ = Plant.objects.update_or_create(
                code="WEST",
                defaults={
                    "organization": org_b,
                    "name": "West Casting Plant",
                    "timezone": "Asia/Kolkata",
                },
            )
            plants = {"EAST": plant_east, "WEST": plant_west}

            created_users: list[str] = []
            memberships: dict[str, Membership] = {}
            for plant_code, username, display_name, role in DEMO_USERS:
                user, created = user_model.objects.get_or_create(
                    username=username,
                    defaults={"is_active": True},
                )
                if created:
                    user.set_password(demo_password)
                    user.save(update_fields=["password"])
                    created_users.append(username)
                membership, _ = Membership.objects.update_or_create(
                    user=user,
                    defaults={
                        "plant": plants[plant_code],
                        "role": role,
                        "display_name": display_name,
                        "is_active": True,
                    },
                )
                memberships[username] = membership

            # East Foundry suppliers & materials
            Supplier.objects.update_or_create(
                plant=plant_east,
                code="ORION",
                defaults={"name": "Orion Recyclers", "is_active": True},
            )
            bharat, _ = Supplier.objects.update_or_create(
                plant=plant_east,
                code="BHARAT",
                defaults={"name": "Bharat Ferro Alloys", "is_active": True},
            )
            Material.objects.update_or_create(
                plant=plant_east,
                code="MS-A",
                defaults={
                    "name": "Baled steel scrap",
                    "grade": "MS-A",
                    "spec_ref": "DEMO-01",
                    "spec_revision": 3,
                    "is_active": True,
                },
            )
            ci_b, _ = Material.objects.update_or_create(
                plant=plant_east,
                code="CI-B",
                defaults={
                    "name": "Cast iron scrap",
                    "grade": "CI-B",
                    "spec_ref": "DEMO-02",
                    "spec_revision": 1,
                    "is_active": True,
                },
            )
            Material.objects.update_or_create(
                plant=plant_east,
                code="OBS-X",
                defaults={
                    "name": "Obsolete scrap spec",
                    "grade": "OBS-X",
                    "spec_ref": "DEMO-00",
                    "spec_revision": 1,
                    "is_active": False,
                },
            )

            # West Casting Plant suppliers & materials (deliberately reusing ORION & MS-A codes)
            Supplier.objects.update_or_create(
                plant=plant_west,
                code="ORION",
                defaults={"name": "Orion Recyclers West", "is_active": True},
            )
            Material.objects.update_or_create(
                plant=plant_west,
                code="MS-A",
                defaults={
                    "name": "Baled steel scrap",
                    "grade": "MS-A",
                    "spec_ref": "DEMO-01",
                    "spec_revision": 3,
                    "is_active": True,
                },
            )

            if not options["no_sample_orders"]:
                po, po_created = PurchaseOrder.objects.get_or_create(
                    plant=plant_east,
                    number="AF-1001",
                    defaults={
                        "supplier": bharat,
                        "buyer": memberships["east.buyer1"],
                        "due_date": date(2026, 12, 31),
                        "status": POStatus.OPEN,
                    },
                )
                if po_created:
                    PurchaseOrderLine.objects.create(
                        purchase_order=po,
                        material=ci_b,
                        material_name=ci_b.name,
                        grade=ci_b.grade,
                        spec_ref=ci_b.spec_ref,
                        spec_revision=ci_b.spec_revision,
                        ordered_kg=Decimal("5000.000"),
                        tolerance_pct=Decimal("0.50"),
                        version=1,
                    )
                    AuditEvent.objects.create(
                        purchase_order=po,
                        plant=plant_east,
                        version=1,
                        action=AuditAction.PO_ISSUED,
                        reference=po.number,
                        actor=memberships["east.buyer1"],
                        role=Role.BUYER,
                        request_id="req_seed_af1001",
                        before_quantities={},
                        after_quantities={
                            "received_kg": "0.000",
                            "accepted_kg": "0.000",
                            "rejected_kg": "0.000",
                            "pending_kg": "0.000",
                            "outstanding_kg": "5000.000",
                            "receivable_kg": "5000.000",
                        },
                        related_case_ids=[],
                    )

        self.stdout.write(
            self.style.SUCCESS("Seeded AlloyFlow synthetic demo plants, suppliers, and materials.")
        )
        if created_users:
            joined = ", ".join(created_users)
            self.stdout.write(f"Created {len(created_users)} synthetic demo accounts: {joined}")
            if generated:
                self.stdout.write(
                    self.style.WARNING(
                        "Synthetic demo password (generated once for newly created accounts ONLY): "
                        f"{demo_password}"
                    )
                )
        else:
            self.stdout.write("All synthetic demo accounts already existed; passwords unchanged.")
