"""Phase 2.1 targeted regression tests: catalog onboarding, atomic demo reset, AF-1056, readiness."""

import re
import secrets
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core import mail
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.demo.services import cleanup_expired_demo_workspaces
from apps.identity.models import DemoWorkspace, Membership
from tests.factories import auth_headers, make_csrf_client, new_key


def _extract_token(body: str) -> str:
    match = re.search(r"token=([A-Za-z0-9_\-]+)", body)
    if not match:
        raise AssertionError(f"No token found in email body: {body!r}")
    return match.group(1)


def _synth_pw() -> str:
    return f"SynP21-{secrets.token_urlsafe(12)}"


@override_settings(
    ALLOYFLOW_REGISTRATION_ENABLED=True,
    ALLOYFLOW_DEMO_ENABLED=True,
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
)
class Phase21StabilizationTests(TestCase):
    def setUp(self) -> None:
        mail.outbox.clear()

    def test_first_workspace_catalog_provisioning_and_first_po(self) -> None:
        pw = _synth_pw()
        email = "first.po@example.test"
        anon = make_csrf_client()
        r_reg = anon.post(
            "/api/v1/auth/register/",
            {"full_name": "Kiran Rao", "email": email, "password": pw, "password_confirm": pw},
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(r_reg.status_code, 202)
        tok = _extract_token(mail.outbox[-1].body)
        self.assertEqual(
            anon.post(
                "/api/v1/auth/verify-email/", {"token": tok}, format="json", **auth_headers(anon)
            ).status_code,
            200,
        )

        c = make_csrf_client()
        self.assertEqual(
            c.post(
                "/api/v1/session/login/",
                {"username": email, "password": pw},
                format="json",
                **auth_headers(c),
            ).status_code,
            200,
        )
        # Account-only user must be blocked from starting demo silently (409)
        self.assertEqual(
            c.post("/api/v1/demo/start/", {}, format="json", **auth_headers(c)).status_code,
            409,
        )

        ws = c.post(
            "/api/v1/workspaces/",
            {
                "organization_name": "Deccan Metals",
                "plant_code": "DEC-01",
                "plant_name": "Deccan Foundry",
            },
            format="json",
            **auth_headers(c),
        )
        self.assertEqual(ws.status_code, 201, ws.content)

        # Starts empty (no synthetic demo leakage)
        cat0 = c.get("/api/v1/catalog/")
        self.assertEqual(cat0.status_code, 200)
        self.assertEqual(len(cat0.json()["suppliers"]), 0)
        self.assertEqual(len(cat0.json()["materials"]), 0)

        # Admin provisions supplier & material and handles duplicate 409 safely
        s_ok = c.post(
            "/api/v1/catalog/suppliers/",
            {"code": "ORION-D", "name": "Orion Metals"},
            format="json",
            **auth_headers(c),
        )
        self.assertEqual(s_ok.status_code, 201, s_ok.content)
        s_dup = c.post(
            "/api/v1/catalog/suppliers/",
            {"code": "ORION-D", "name": "Orion Metals Dup"},
            format="json",
            **auth_headers(c),
        )
        self.assertEqual(s_dup.status_code, 409)

        m_ok = c.post(
            "/api/v1/catalog/materials/",
            {
                "code": "SCRAP-1",
                "name": "Baled steel scrap",
                "grade": "MS-A",
                "spec_ref": "SPEC-1",
                "spec_revision": 2,
            },
            format="json",
            **auth_headers(c),
        )
        self.assertEqual(m_ok.status_code, 201, m_ok.content)

        # Issue first PO using newly provisioned plant-scoped catalog
        po = c.post(
            "/api/v1/orders/",
            {
                "number": "DM-1001",
                "supplier_id": s_ok.json()["id"],
                "material_id": m_ok.json()["id"],
                "ordered_kg": "2500.000",
                "due_date": "2026-12-31",
                "tolerance_pct": "0.50",
            },
            format="json",
            **auth_headers(c, key=new_key("first-po")),
        )
        self.assertEqual(po.status_code, 201, po.content)

    def test_atomic_demo_reset_failure_preserves_old_workspace_and_cleanup(self) -> None:
        c = make_csrf_client()
        r = c.post("/api/v1/demo/start/", {}, format="json", **auth_headers(c))
        self.assertEqual(r.status_code, 201)
        ws1_id = r.json()["demo"]["workspace_id"]

        # Force provisioning failure during reset -> transaction rolls back, old workspace stays active
        with patch("apps.demo.services.seed_demo_workspace", side_effect=RuntimeError("boom")):
            r_fail = c.post("/api/v1/demo/reset/", {}, format="json", **auth_headers(c))
        self.assertEqual(r_fail.status_code, 500)

        ws1 = DemoWorkspace.objects.get(pk=ws1_id)
        self.assertTrue(ws1.is_active)
        self.assertTrue(Membership.objects.get(pk=ws1.buyer_membership_id).is_active)
        self.assertEqual(c.get("/api/v1/orders/").status_code, 200)

        # Cleanup preserves active workspace and only deactivates expired ones
        self.assertEqual(cleanup_expired_demo_workspaces(dry_run=False), 0)
        self.assertTrue(DemoWorkspace.objects.get(pk=ws1_id).is_active)

        DemoWorkspace.objects.filter(pk=ws1_id).update(
            idle_expires_at=timezone.now() - timedelta(minutes=1)
        )
        self.assertEqual(cleanup_expired_demo_workspaces(dry_run=True), 1)
        self.assertEqual(cleanup_expired_demo_workspaces(dry_run=False), 1)
        self.assertFalse(DemoWorkspace.objects.get(pk=ws1_id).is_active)

    def test_af1056_full_replacement_lifecycle(self) -> None:
        c = make_csrf_client()
        r = c.post("/api/v1/demo/start/", {}, format="json", **auth_headers(c))
        self.assertEqual(r.status_code, 201)
        orders = c.get("/api/v1/orders/?q=AF-1056").json()["results"]
        po = next(o for o in orders if o["number"] == "AF-1056")
        po_id = po["id"]
        line_id = po["line_id"]
        ver = po["version"]

        # v2: Stores posts 4500 kg (gross 7500, tare 3000)
        self.assertEqual(
            c.post(
                "/api/v1/demo/switch-persona/",
                {"persona": "STORES"},
                format="json",
                **auth_headers(c),
            ).status_code,
            200,
        )
        r1 = c.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "TEST-DC-01",
                "ticket": "TEST-W-01",
                "lot": "TEST-L-01",
                "declared_kg": "4500.000",
                "gross_kg": "7500.000",
                "tare_kg": "3000.000",
            },
            format="json",
            **auth_headers(c, key=new_key("af56-r1"), version=ver),
        )
        self.assertEqual(r1.status_code, 201, r1.content)
        ver = r1.json()["version"]

        # v3: QA accepts 4400, rejects 100 off-grade -> 1 quality case
        self.assertEqual(
            c.post(
                "/api/v1/demo/switch-persona/",
                {"persona": "QA"},
                format="json",
                **auth_headers(c),
            ).status_code,
            200,
        )
        i1 = c.post(
            f"/api/v1/receipts/{r1.json()['resource_id']}/inspection/",
            {
                "accepted_kg": "4400.000",
                "rejection_code": "OFF_GRADE",
                "evidence_ref": "TEST-QC-01",
                "note": "100 kg off-grade",
            },
            format="json",
            **auth_headers(c, key=new_key("af56-i1"), version=ver),
        )
        self.assertEqual(i1.status_code, 201, i1.content)
        ver = i1.json()["version"]
        case_id = i1.json()["case_ids"][0]

        # v4: Stores posts replacement 100 kg (gross 3100, tare 3000)
        self.assertEqual(
            c.post(
                "/api/v1/demo/switch-persona/",
                {"persona": "STORES"},
                format="json",
                **auth_headers(c),
            ).status_code,
            200,
        )
        r2 = c.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "TEST-DC-02",
                "ticket": "TEST-W-02",
                "lot": "TEST-L-02",
                "declared_kg": "100.000",
                "gross_kg": "3100.000",
                "tare_kg": "3000.000",
            },
            format="json",
            **auth_headers(c, key=new_key("af56-r2"), version=ver),
        )
        self.assertEqual(r2.status_code, 201, r2.content)
        ver = r2.json()["version"]

        # v5: QA accepts replacement 100 kg
        self.assertEqual(
            c.post(
                "/api/v1/demo/switch-persona/",
                {"persona": "QA"},
                format="json",
                **auth_headers(c),
            ).status_code,
            200,
        )
        i2 = c.post(
            f"/api/v1/receipts/{r2.json()['resource_id']}/inspection/",
            {
                "accepted_kg": "100.000",
                "evidence_ref": "TEST-QC-02",
                "note": "Replacement accepted",
            },
            format="json",
            **auth_headers(c, key=new_key("af56-i2"), version=ver),
        )
        self.assertEqual(i2.status_code, 201, i2.content)
        ver = i2.json()["version"]

        # Buyer: closure still blocked by open discrepancy case at v5
        self.assertEqual(
            c.post(
                "/api/v1/demo/switch-persona/",
                {"persona": "BUYER"},
                format="json",
                **auth_headers(c),
            ).status_code,
            200,
        )
        blk = c.post(
            f"/api/v1/orders/{po_id}/close/",
            {},
            format="json",
            **auth_headers(c, key=new_key("af56-blk"), version=ver),
        )
        self.assertEqual(blk.status_code, 409)

        # v6: Buyer resolves discrepancy case
        res = c.post(
            f"/api/v1/cases/{case_id}/resolve/",
            {
                "outcome": "REPLACED",
                "evidence_ref": "TEST-EV-01",
                "note": "Replacement accepted in QC-02",
            },
            format="json",
            **auth_headers(c, key=new_key("af56-res"), version=ver),
        )
        self.assertEqual(res.status_code, 200, res.content)
        ver = res.json()["version"]

        # v7: Buyer closes order
        cls = c.post(
            f"/api/v1/orders/{po_id}/close/",
            {},
            format="json",
            **auth_headers(c, key=new_key("af56-cls"), version=ver),
        )
        self.assertEqual(cls.status_code, 200, cls.content)

        final = c.get(f"/api/v1/orders/{po_id}/").json()
        self.assertEqual(final["status"], "CLOSED")
        self.assertEqual(final["version"], 7)
        self.assertEqual(Decimal(final["ordered_kg"]), Decimal("4500.000"))
        self.assertEqual(Decimal(final["received_kg"]), Decimal("4600.000"))
        self.assertEqual(Decimal(final["accepted_kg"]), Decimal("4500.000"))
        self.assertEqual(Decimal(final["pending_kg"]), Decimal("0.000"))
        self.assertEqual(Decimal(final["rejected_kg"]), Decimal("100.000"))
        self.assertEqual(Decimal(final["outstanding_kg"]), Decimal("0.000"))
        self.assertEqual(final["open_case_count"], 0)

    def test_session_returns_csrf_metadata_and_rejects_bad_token(self) -> None:
        c = make_csrf_client()
        sess = c.get("/api/v1/session/")
        self.assertEqual(sess.status_code, 200)
        body = sess.json()
        self.assertIn("csrf_token", body)
        self.assertTrue(body["csrf_token"])
        self.assertIn("csrf_cookie_name", body)

        # Missing CSRF token -> 403
        r_missing = c.post("/api/v1/demo/start/", {}, format="json")
        self.assertEqual(r_missing.status_code, 403)

        # Invalid CSRF token -> 403
        r_invalid = c.post(
            "/api/v1/demo/start/",
            {},
            format="json",
            HTTP_X_CSRFTOKEN="invalid-token-value",
        )
        self.assertEqual(r_invalid.status_code, 403)

        # Exact masked token from session JSON -> 201
        r_ok = c.post(
            "/api/v1/demo/start/",
            {},
            format="json",
            HTTP_X_CSRFTOKEN=body["csrf_token"],
        )
        self.assertEqual(r_ok.status_code, 201, r_ok.content)
        self.assertIn("csrf_token", r_ok.json())

        # Switch persona returns fresh csrf_token
        r_sw = c.post(
            "/api/v1/demo/switch-persona/",
            {"persona": "STORES"},
            format="json",
            HTTP_X_CSRFTOKEN=r_ok.json()["csrf_token"],
        )
        self.assertEqual(r_sw.status_code, 200, r_sw.content)
        self.assertIn("csrf_token", r_sw.json())
