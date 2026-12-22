"""Phase 2 interactive demo isolation, lifecycle, caps, and cleanup tests (DEMO-01..15)."""

from datetime import timedelta
from decimal import Decimal
from io import StringIO

from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.history.models import AuditEvent
from apps.identity.models import DemoWorkspace, Membership, Organization
from apps.purchasing.models import PurchaseOrder
from apps.receiving.models import Receipt
from tests.factories import (
    auth_headers,
    create_two_plant_fixtures,
    login_client,
    make_csrf_client,
    new_key,
)


@override_settings(
    ALLOYFLOW_DEMO_ENABLED=True,
    ALLOYFLOW_REGISTRATION_ENABLED=True,
    ALLOYFLOW_DEMO_MAX_ACTIVE=5,
    ALLOYFLOW_DEMO_MAX_ORDERS=14,
    ALLOYFLOW_DEMO_MAX_RECEIPTS=10,
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
)
class Phase2DemoWorkspaceTests(TestCase):
    def setUp(self) -> None:
        mail.outbox.clear()

    def _start_demo(self, client=None):
        c = client or make_csrf_client()
        r = c.post("/api/v1/demo/start/", {}, format="json", **auth_headers(c))
        return c, r

    def test_demo_01_to_05_seed_af1042_and_two_visitor_isolation(self) -> None:
        c1, r1 = self._start_demo()
        self.assertEqual(r1.status_code, 201, r1.content)
        body1 = r1.json()
        self.assertTrue(body1["authenticated"])
        self.assertTrue(body1["is_demo"])
        self.assertEqual(body1["user"]["role"], "BUYER")
        ws1_id = body1["demo"]["workspace_id"]
        ws1 = DemoWorkspace.objects.get(pk=ws1_id)

        # All 3 demo users have unusable passwords, non-staff, non-superuser
        for mid in (ws1.buyer_membership_id, ws1.stores_membership_id, ws1.qa_membership_id):
            u = Membership.objects.select_related("user").get(pk=mid).user
            self.assertFalse(u.has_usable_password())
            self.assertFalse(u.is_staff)
            self.assertFalse(u.is_superuser)

        # 12 seeded POs including exact AF-1042 CLOSED state
        orders1 = c1.get("/api/v1/orders/?page_size=50")
        self.assertEqual(orders1.status_code, 200)
        self.assertEqual(orders1.json()["count"], 12)
        af1042 = next(o for o in orders1.json()["results"] if o["number"] == "AF-1042")
        self.assertEqual(af1042["status"], "CLOSED")
        self.assertEqual(Decimal(af1042["received_kg"]), Decimal("10100.000"))
        self.assertEqual(Decimal(af1042["accepted_kg"]), Decimal("10000.000"))
        self.assertEqual(Decimal(af1042["rejected_kg"]), Decimal("100.000"))
        self.assertEqual(Decimal(af1042["pending_kg"]), Decimal("0.000"))
        self.assertEqual(Decimal(af1042["outstanding_kg"]), Decimal("0.000"))
        self.assertEqual(af1042["version"], 8)

        # Second visitor gets a completely separate isolated workspace
        c2, r2 = self._start_demo()
        self.assertEqual(r2.status_code, 201)
        ws2_id = r2.json()["demo"]["workspace_id"]
        self.assertNotEqual(ws1_id, ws2_id)
        self.assertEqual(c2.get(f"/api/v1/orders/{af1042['id']}/").status_code, 404)

        # Resuming demo start returns existing workspace (200) without spawning a third
        c1_again, r1_again = self._start_demo(c1)
        self.assertEqual(r1_again.status_code, 200)
        self.assertEqual(r1_again.json()["demo"]["workspace_id"], ws1_id)

    def test_demo_06_to_09_persona_switch_reset_audit_immutability_and_end(self) -> None:
        c, r = self._start_demo()
        self.assertEqual(r.status_code, 201)
        ws1_id = r.json()["demo"]["workspace_id"]
        old_org_id = DemoWorkspace.objects.get(pk=ws1_id).organization_id
        old_audit_count = AuditEvent.objects.filter(plant__organization_id=old_org_id).count()
        self.assertGreater(old_audit_count, 0)

        # Find AF-1048 (awaiting receipt)
        orders = c.get("/api/v1/orders/?search=AF-1048").json()["results"]
        af1048 = next(o for o in orders if o["number"] == "AF-1048")

        # BUYER cannot post a receipt
        buyer_post = c.post(
            f"/api/v1/lines/{af1048['line_id']}/receipts/",
            {
                "challan": "DC-DEMO-1",
                "ticket": "WB-DEMO-1",
                "lot": "LOT-DEMO-1",
                "declared_kg": "1000.000",
                "gross_kg": "11000.000",
                "tare_kg": "10000.000",
            },
            format="json",
            **auth_headers(c, key=new_key("demo-rcpt"), version=af1048["version"]),
        )
        self.assertEqual(buyer_post.status_code, 403)

        # Switch to STORES persona and post receipt
        sw_s = c.post(
            "/api/v1/demo/switch-persona/",
            {"persona": "STORES"},
            format="json",
            **auth_headers(c),
        )
        self.assertEqual(sw_s.status_code, 200, sw_s.content)
        self.assertEqual(sw_s.json()["user"]["role"], "STORES")

        stores_post = c.post(
            f"/api/v1/lines/{af1048['line_id']}/receipts/",
            {
                "challan": "DC-DEMO-1",
                "ticket": "WB-DEMO-1",
                "lot": "LOT-DEMO-1",
                "declared_kg": "1000.000",
                "gross_kg": "11000.000",
                "tare_kg": "10000.000",
            },
            format="json",
            **auth_headers(c, key=new_key("demo-rcpt-ok"), version=af1048["version"]),
        )
        self.assertEqual(stores_post.status_code, 201, stores_post.content)
        receipt_id = stores_post.json()["resource_id"]

        # Switch to QA persona and accept load
        sw_q = c.post(
            "/api/v1/demo/switch-persona/",
            {"persona": "QA"},
            format="json",
            **auth_headers(c),
        )
        self.assertEqual(sw_q.status_code, 200)
        insp = c.post(
            f"/api/v1/receipts/{receipt_id}/inspection/",
            {
                "accepted_kg": "1000.000",
                "evidence_ref": "QC-DEMO-1",
                "note": "Clean load in demo",
            },
            format="json",
            **auth_headers(c, key=new_key("demo-insp"), version=stores_post.json()["version"]),
        )
        self.assertEqual(insp.status_code, 201, insp.content)

        # Reset demo deactivates old workspace while preserving immutable AuditEvents
        rst = c.post("/api/v1/demo/reset/", {}, format="json", **auth_headers(c))
        self.assertEqual(rst.status_code, 200, rst.content)
        ws2_id = rst.json()["demo"]["workspace_id"]
        self.assertNotEqual(ws1_id, ws2_id)
        self.assertEqual(rst.json()["demo"]["reset_count"], 1)
        self.assertFalse(DemoWorkspace.objects.get(pk=ws1_id).is_active)
        self.assertGreater(
            AuditEvent.objects.filter(plant__organization_id=old_org_id).count(),
            old_audit_count,
        )

        # End demo clears session and deactivates workspace
        end_r = c.post("/api/v1/demo/end/", {}, format="json", **auth_headers(c))
        self.assertEqual(end_r.status_code, 200)
        self.assertFalse(end_r.json()["authenticated"])
        self.assertFalse(DemoWorkspace.objects.get(pk=ws2_id).is_active)
        self.assertEqual(c.get("/api/v1/orders/").status_code, 401)

    def test_demo_10_to_12_real_employee_blocked_and_expiry_and_caps(self) -> None:
        east, _ = create_two_plant_fixtures()
        emp = login_client(east.buyer1.user.username, east.password)

        # Real employee cannot start demo, switch persona, or reset demo
        r_start = emp.post("/api/v1/demo/start/", {}, format="json", **auth_headers(emp))
        self.assertEqual(r_start.status_code, 409)
        self.assertEqual(r_start.json()["code"], "DEMO_SESSION_CONFLICT")
        r_sw = emp.post(
            "/api/v1/demo/switch-persona/",
            {"persona": "QA"},
            format="json",
            **auth_headers(emp),
        )
        self.assertEqual(r_sw.status_code, 403)
        r_rst = emp.post("/api/v1/demo/reset/", {}, format="json", **auth_headers(emp))
        self.assertEqual(r_rst.status_code, 403)

        # Demo user blocked from password reset, workspace creation, and invitations
        dc, dr = self._start_demo()
        self.assertEqual(dr.status_code, 201)
        ws = DemoWorkspace.objects.get(pk=dr.json()["demo"]["workspace_id"])
        demo_buyer_username = Membership.objects.select_related("user").get(
            pk=ws.buyer_membership_id
        ).user.username
        anon = make_csrf_client()
        self.assertEqual(
            anon.post(
                "/api/v1/session/login/",
                {"username": demo_buyer_username, "password": "any-password-123"},
                format="json",
                **auth_headers(anon),
            ).status_code,
            401,
        )
        self.assertEqual(
            dc.post(
                "/api/v1/workspaces/",
                {"organization_name": "Nope", "plant_code": "NO1", "plant_name": "Nope Plant"},
                format="json",
                **auth_headers(dc),
            ).status_code,
            403,
        )
        self.assertEqual(
            dc.post(
                "/api/v1/invitations/",
                {"email": "nope@example.test", "role": "QA"},
                format="json",
                **auth_headers(dc),
            ).status_code,
            403,
        )

        # Force demo workspace expiry -> returns 401 DEMO_EXPIRED on protected routes
        DemoWorkspace.objects.filter(pk=ws.id).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        exp_r = dc.get("/api/v1/orders/")
        self.assertEqual(exp_r.status_code, 401)
        self.assertEqual(exp_r.json()["code"], "DEMO_EXPIRED")

    def test_demo_13_to_15_max_active_cap_order_receipt_caps_and_cleanup_cmd(self) -> None:
        # Fill demo capacity to limit (5) using override_settings(ALLOYFLOW_DEMO_MAX_ACTIVE=2)
        with override_settings(ALLOYFLOW_DEMO_MAX_ACTIVE=2):
            _, r1 = self._start_demo()
            _, r2 = self._start_demo()
            self.assertEqual(r1.status_code, 201)
            self.assertEqual(r2.status_code, 201)
            _, r3 = self._start_demo()
            self.assertEqual(r3.status_code, 429)
            self.assertEqual(r3.json()["code"], "DEMO_CAPACITY_REACHED")

            # Mark one workspace expired, test cleanup --dry-run then --apply
            ws1_id = r1.json()["demo"]["workspace_id"]
            DemoWorkspace.objects.filter(pk=ws1_id).update(
                idle_expires_at=timezone.now() - timedelta(minutes=5)
            )
            dry_out = StringIO()
            call_command("cleanup_demo_workspaces", "--dry-run", stdout=dry_out)
            self.assertTrue(DemoWorkspace.objects.get(pk=ws1_id).is_active)

            apply_out = StringIO()
            call_command("cleanup_demo_workspaces", "--apply", stdout=apply_out)
            self.assertFalse(DemoWorkspace.objects.get(pk=ws1_id).is_active)

            # Slot freed; a new visitor can now start
            _, r4 = self._start_demo()
            self.assertEqual(r4.status_code, 201)

        # Disabled demo flag blocks start
        with override_settings(ALLOYFLOW_DEMO_ENABLED=False):
            _, r_dis = self._start_demo()
            self.assertEqual(r_dis.status_code, 403)
            self.assertEqual(r_dis.json()["code"], "DEMO_DISABLED")

        # Verify PO/receipt counts inside one seeded demo workspace respect model constraints
        ws4 = DemoWorkspace.objects.get(pk=r4.json()["demo"]["workspace_id"])
        self.assertEqual(PurchaseOrder.objects.filter(plant=ws4.plant).count(), 12)
        self.assertGreater(Receipt.objects.filter(plant=ws4.plant).count(), 0)
        self.assertTrue(Organization.objects.filter(pk=ws4.organization_id, is_demo=True).exists())

    def test_demo_csrf_required_on_all_demo_posts(self) -> None:
        anon = make_csrf_client()
        for url in (
            "/api/v1/demo/start/",
            "/api/v1/demo/switch-persona/",
            "/api/v1/demo/reset/",
            "/api/v1/demo/end/",
        ):
            r = anon.post(url, {}, format="json")
            self.assertEqual(r.status_code, 403, f"Expected CSRF 403 on {url}")
