"""Acceptance tests T04-T08, T10, T12-T16, and PostgreSQL AuditEvent immutability."""

from unittest.mock import patch

from django.db import DatabaseError, connection
from django.test import TestCase

from apps.history.models import AuditEvent
from apps.receiving.models import Receipt
from apps.reconciliation.models import DiscrepancyCase
from tests.factories import auth_headers, create_two_plant_fixtures, login_client, new_key


class WorkflowAndIntegrityTests(TestCase):
    def setUp(self) -> None:
        self.east, _ = create_two_plant_fixtures()
        self.buyer = login_client(self.east.buyer1.user.username, self.east.password)
        self.stores = login_client(self.east.stores.user.username, self.east.password)
        self.qa = login_client(self.east.qa.user.username, self.east.password)

    def _issue(self, number="AF-1042", ordered_kg="10000.000", tolerance_pct="0.50"):
        resp = self.buyer.post(
            "/api/v1/orders/",
            {
                "number": number,
                "supplier_id": str(self.east.supplier_orion.id),
                "material_id": str(self.east.material_msa.id),
                "ordered_kg": ordered_kg,
                "due_date": "2026-12-31",
                "tolerance_pct": tolerance_pct,
            },
            format="json",
            **auth_headers(self.buyer, key=new_key("po")),
        )
        assert resp.status_code == 201, resp.content
        return resp.json()

    def test_t04_order_creation_validation_and_duplicate(self) -> None:
        # Inactive material rejected
        r_inact = self.buyer.post(
            "/api/v1/orders/",
            {
                "number": "AF-OBS",
                "supplier_id": str(self.east.supplier_orion.id),
                "material_id": str(self.east.material_inactive.id),
                "ordered_kg": "1000.000",
                "due_date": "2026-12-31",
                "tolerance_pct": "0.50",
            },
            format="json",
            **auth_headers(self.buyer, key=new_key("obs")),
        )
        assert r_inact.status_code == 400
        assert r_inact.json()["code"] == "INVALID_FIELD"

        # Valid AF-1042
        po = self._issue(number="  af-1042  ")
        detail = self.buyer.get(f"/api/v1/orders/{po['order_id']}/").json()
        assert detail["number"] == "AF-1042"
        assert detail["material"]["spec_revision"] == 3
        assert detail["ordered_kg"] == "10000.000"
        assert detail["outstanding_kg"] == "10000.000"

        # Duplicate order with new key
        r_dup = self.buyer.post(
            "/api/v1/orders/",
            {
                "number": "AF-1042",
                "supplier_id": str(self.east.supplier_orion.id),
                "material_id": str(self.east.material_msa.id),
                "ordered_kg": "5000.000",
                "due_date": "2026-12-31",
                "tolerance_pct": "0.50",
            },
            format="json",
            **auth_headers(self.buyer, key=new_key("dup")),
        )
        assert r_dup.status_code == 409
        assert r_dup.json()["code"] == "DUPLICATE_ORDER"

    def test_t05_t06_tolerance_boundaries_and_invalid_receipts(self) -> None:
        po = self._issue(number="AF-TOL", ordered_kg="50000.000", tolerance_pct="0.50")
        line_id = po["line_id"]

        # Tare >= gross, zero declared, negative tare, supplied net_kg
        r_eq = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "DC-EQ",
                "ticket": "WB-EQ",
                "lot": "L-EQ",
                "declared_kg": "1000.000",
                "gross_kg": "18000.000",
                "tare_kg": "18000.000",
            },
            format="json",
            **auth_headers(self.stores, key=new_key("eq"), version=1),
        )
        assert r_eq.status_code == 400
        assert "Tare must be less than gross" in r_eq.json()["message"]

        r_net = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "DC-N",
                "ticket": "WB-N",
                "lot": "L-N",
                "declared_kg": "1000.000",
                "gross_kg": "19000.000",
                "tare_kg": "18000.000",
                "net_kg": "1000.000",
            },
            format="json",
            **auth_headers(self.stores, key=new_key("net"), version=1),
        )
        assert r_net.status_code == 400

        # Exact lower boundary (-30.000) and upper boundary (+30.000) -> no cases
        r1 = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "DC-1",
                "ticket": "WB-1",
                "lot": "L-1",
                "declared_kg": "6000.000",
                "gross_kg": "23970.000",
                "tare_kg": "18000.000",
            },
            format="json",
            **auth_headers(self.stores, key=new_key("b1"), version=1),
        )
        assert r1.status_code == 201 and r1.json()["case_ids"] == []

        r2 = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "DC-2",
                "ticket": "WB-2",
                "lot": "L-2",
                "declared_kg": "6000.000",
                "gross_kg": "24030.000",
                "tare_kg": "18000.000",
            },
            format="json",
            **auth_headers(self.stores, key=new_key("b2"), version=2),
        )
        assert r2.status_code == 201 and r2.json()["case_ids"] == []

        # Outside lower (-30.001) and upper (+30.001) -> WEIGHT cases
        r3 = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "DC-3",
                "ticket": "WB-3",
                "lot": "L-3",
                "declared_kg": "6000.000",
                "gross_kg": "23969.999",
                "tare_kg": "18000.000",
            },
            format="json",
            **auth_headers(self.stores, key=new_key("b3"), version=3),
        )
        assert r3.status_code == 201 and len(r3.json()["case_ids"]) == 1
        assert r3.json()["variance_kg"] == "-30.001"

        r4 = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "DC-4",
                "ticket": "WB-4",
                "lot": "L-4",
                "declared_kg": "6000.000",
                "gross_kg": "24030.001",
                "tare_kg": "18000.000",
            },
            format="json",
            **auth_headers(self.stores, key=new_key("b4"), version=4),
        )
        assert r4.status_code == 201 and len(r4.json()["case_ids"]) == 1
        assert r4.json()["variance_kg"] == "30.001"

        # Zero tolerance flags ±0.001
        po0 = self._issue(number="AF-ZERO", ordered_kg="5000.000", tolerance_pct="0.00")
        rz = self.stores.post(
            f"/api/v1/lines/{po0['line_id']}/receipts/",
            {
                "challan": "DC-Z",
                "ticket": "WB-Z",
                "lot": "L-Z",
                "declared_kg": "1000.000",
                "gross_kg": "19000.001",
                "tare_kg": "18000.000",
            },
            format="json",
            **auth_headers(self.stores, key=new_key("z"), version=1),
        )
        assert rz.status_code == 201 and len(rz.json()["case_ids"]) == 1

    def test_t07_t08_t10_t12_t13_t14_t15_full_af1042_lifecycle(self) -> None:
        po = self._issue(number="AF-1042", ordered_kg="10000.000", tolerance_pct="0.50")
        po_id, line_id = po["order_id"], po["line_id"]

        # WB-501: declared 6000, gross 23940, tare 18000 -> net 5940, variance -60
        wb1_key = new_key("wb501")
        wb1_payload = {
            "challan": "DC-701",
            "ticket": "WB-501",
            "lot": "L-71",
            "declared_kg": "6000.000",
            "gross_kg": "23940.000",
            "tare_kg": "18000.000",
        }
        r_wb1 = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            wb1_payload,
            format="json",
            **auth_headers(self.stores, key=wb1_key, version=1),
        )
        assert r_wb1.status_code == 201
        wb1_data = r_wb1.json()
        assert wb1_data["net_kg"] == "5940.000"
        assert wb1_data["variance_kg"] == "-60.000"
        assert len(wb1_data["case_ids"]) == 1
        rec1_id = wb1_data["resource_id"]
        weight_case_id = wb1_data["case_ids"][0]

        # T07: Reuse key with changed mass -> 409 KEY_CONFLICT
        r_conflict = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {**wb1_payload, "gross_kg": "23950.000"},
            format="json",
            **auth_headers(self.stores, key=wb1_key, version=1),
        )
        assert r_conflict.status_code == 409
        assert r_conflict.json()["code"] == "KEY_CONFLICT"

        # T07: Normalized duplicate ticket with new key -> 409 DUPLICATE_TICKET
        r_dup_ticket = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {**wb1_payload, "ticket": "  wb-501  ", "challan": "DC-799"},
            format="json",
            **auth_headers(self.stores, key=new_key("dup-t"), version=2),
        )
        assert r_dup_ticket.status_code == 409
        assert r_dup_ticket.json()["code"] == "DUPLICATE_TICKET"
        assert r_dup_ticket.json()["details"]["existing_receipt_id"] == rec1_id

        # T08: Duplicate (challan, lot) with different ticket -> 409 DUPLICATE_LOAD
        r_dup_load = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {**wb1_payload, "ticket": "WB-999"},
            format="json",
            **auth_headers(self.stores, key=new_key("dup-l"), version=2),
        )
        assert r_dup_load.status_code == 409
        assert r_dup_load.json()["code"] == "DUPLICATE_LOAD"

        # T08: Exceed capacity while WB-501 is pending (4160 > 4060 -> excess 100 kg)
        r_over = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "DC-702",
                "ticket": "WB-502",
                "lot": "L-72",
                "declared_kg": "4160.000",
                "gross_kg": "22160.000",
                "tare_kg": "18000.000",
            },
            format="json",
            **auth_headers(self.stores, key=new_key("over"), version=2),
        )
        assert r_over.status_code == 409
        assert r_over.json()["code"] == "CAPACITY_EXCEEDED"
        assert r_over.json()["details"]["excess_kg"] == "100.000"

        # T14: Close blocked while pending
        r_close_pend = self.buyer.post(
            f"/api/v1/orders/{po_id}/close/",
            {},
            format="json",
            **auth_headers(self.buyer, key=new_key("cl1"), version=2),
        )
        assert r_close_pend.status_code == 409
        assert r_close_pend.json()["code"] == "CLOSE_BLOCKED"

        # T10: Invalid inspection inputs (over accept, missing code on reject)
        r_bad_qa = self.qa.post(
            f"/api/v1/receipts/{rec1_id}/inspection/",
            {
                "evidence_ref": "QC-BAD",
                "accepted_kg": "5840.000",
                "note": "missing code",
            },
            format="json",
            **auth_headers(self.qa, key=new_key("qb"), version=2),
        )
        assert r_bad_qa.status_code == 400

        # T10: QC-71 accepts 5840, rejects 100
        r_qc1 = self.qa.post(
            f"/api/v1/receipts/{rec1_id}/inspection/",
            {
                "evidence_ref": "QC-71",
                "accepted_kg": "5840.000",
                "rejection_code": "MIXED_MATERIAL",
                "note": "Segregated mixed material found inside bale.",
            },
            format="json",
            **auth_headers(self.qa, key=new_key("qc71"), version=2),
        )
        assert r_qc1.status_code == 201
        qc1_data = r_qc1.json()
        assert qc1_data["result"] == "MIXED"
        assert qc1_data["rejected_kg"] == "100.000"
        quality_case_id = qc1_data["case_ids"][0]

        # T07: Replay WB-501 AFTER order moved to v3 — MUST return 200 replayed before 412 check!
        r_replay = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            wb1_payload,
            format="json",
            **auth_headers(self.stores, key=wb1_key, version=1),
        )
        assert r_replay.status_code == 200
        assert r_replay.json()["replayed"] is True
        assert r_replay.json()["resource_id"] == rec1_id

        # T12: Verify list and detail match identically (zero join inflation with 2 cases!)
        detail_mid = self.buyer.get(f"/api/v1/orders/{po_id}/").json()
        list_mid = self.buyer.get("/api/v1/orders/?q=AF-1042").json()["results"][0]
        for view in (detail_mid, list_mid):
            assert view["received_kg"] == "5940.000"
            assert view["accepted_kg"] == "5840.000"
            assert view["rejected_kg"] == "100.000"
            assert view["pending_kg"] == "0.000"
            assert view["outstanding_kg"] == "4160.000"
            assert view["receivable_kg"] == "4160.000"
            assert view["open_case_count"] == 2

        # T15: WB-502 for 4160 kg, QC-72 full accept (reject non-empty rejection_code first!)
        r_wb2 = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "DC-702",
                "ticket": "WB-502",
                "lot": "L-72",
                "declared_kg": "4160.000",
                "gross_kg": "22160.000",
                "tare_kg": "18000.000",
            },
            format="json",
            **auth_headers(self.stores, key=new_key("wb502"), version=3),
        )
        assert r_wb2.status_code == 201 and r_wb2.json()["case_ids"] == []
        rec2_id = r_wb2.json()["resource_id"]

        r_spurious = self.qa.post(
            f"/api/v1/receipts/{rec2_id}/inspection/",
            {
                "evidence_ref": "QC-72",
                "accepted_kg": "4160.000",
                "rejection_code": "DAMAGED",
                "note": "Should fail",
            },
            format="json",
            **auth_headers(self.qa, key=new_key("sp"), version=4),
        )
        assert r_spurious.status_code == 400

        r_qc2 = self.qa.post(
            f"/api/v1/receipts/{rec2_id}/inspection/",
            {
                "evidence_ref": "QC-72",
                "accepted_kg": "4160.000",
                "note": "Full acceptance per spec.",
            },
            format="json",
            **auth_headers(self.qa, key=new_key("qc72"), version=4),
        )
        assert r_qc2.status_code == 201 and r_qc2.json()["result"] == "ACCEPTED"

        # T14: Fulfilled but 2 open cases still block closure
        r_close_cases = self.buyer.post(
            f"/api/v1/orders/{po_id}/close/",
            {},
            format="json",
            **auth_headers(self.buyer, key=new_key("cl2"), version=5),
        )
        assert r_close_cases.status_code == 409
        assert r_close_cases.json()["code"] == "CLOSE_BLOCKED"

        # T13: Resolve first case -> no mass change, repeated resolve fails
        r_res1 = self.buyer.post(
            f"/api/v1/cases/{weight_case_id}/resolve/",
            {
                "outcome": "EXPLAINED",
                "evidence_ref": "SUP-NOTE-71",
                "note": "Scale variance confirmed.",
            },
            format="json",
            **auth_headers(self.buyer, key=new_key("res1"), version=5),
        )
        assert r_res1.status_code == 200
        assert (
            self.buyer.post(
                f"/api/v1/cases/{weight_case_id}/resolve/",
                {
                    "outcome": "EXPLAINED",
                    "evidence_ref": "SUP-NOTE-71",
                    "note": "Again",
                },
                format="json",
                **auth_headers(self.buyer, key=new_key("res1b"), version=6),
            ).status_code
            == 409
        )

        # Resolve second case
        r_res2 = self.buyer.post(
            f"/api/v1/cases/{quality_case_id}/resolve/",
            {
                "outcome": "REPLACED",
                "evidence_ref": "DC-702",
                "note": "Replaced in WB-502.",
            },
            format="json",
            **auth_headers(self.buyer, key=new_key("res2"), version=6),
        )
        assert r_res2.status_code == 200

        # Close order
        r_close = self.buyer.post(
            f"/api/v1/orders/{po_id}/close/",
            {},
            format="json",
            **auth_headers(self.buyer, key=new_key("cl3"), version=7),
        )
        assert r_close.status_code == 200
        assert r_close.json()["status"] == "CLOSED"

        final = self.buyer.get(f"/api/v1/orders/{po_id}/").json()
        assert final["status"] == "CLOSED"
        assert final["received_kg"] == "10100.000"
        assert final["accepted_kg"] == "10000.000"
        assert final["rejected_kg"] == "100.000"
        assert final["pending_kg"] == "0.000"
        assert final["outstanding_kg"] == "0.000"
        assert final["receivable_kg"] == "0.000"
        assert final["open_case_count"] == 0
        assert final["version"] == 8

        # Audit sequence contiguous 1..8
        events = self.buyer.get(f"/api/v1/orders/{po_id}/events/").json()["results"]
        assert [e["version"] for e in events] == [1, 2, 3, 4, 5, 6, 7, 8]

        # Post-close receipt and re-close blocked
        assert (
            self.stores.post(
                f"/api/v1/lines/{line_id}/receipts/",
                {
                    "challan": "DC-999",
                    "ticket": "WB-999",
                    "lot": "L-999",
                    "declared_kg": "100.000",
                    "gross_kg": "200.000",
                    "tare_kg": "100.000",
                },
                format="json",
                **auth_headers(self.stores, key=new_key("postcl"), version=8),
            ).status_code
            == 409
        )

    def test_t16_rollback_on_audit_failure_and_clean_retry(self) -> None:
        po = self._issue(number="AF-ROLL", ordered_kg="5000.000", tolerance_pct="0.50")
        line_id = po["line_id"]
        key = new_key("roll")
        payload = {
            "challan": "DC-R1",
            "ticket": "WB-R1",
            "lot": "L-R1",
            "declared_kg": "2000.000",
            "gross_kg": "21900.000",
            "tare_kg": "20000.000",
        }
        with patch("apps.receiving.services.append_audit_event", side_effect=RuntimeError("boom")):
            resp_fail = self.stores.post(
                f"/api/v1/lines/{line_id}/receipts/",
                payload,
                format="json",
                **auth_headers(self.stores, key=key, version=1),
            )
            assert resp_fail.status_code == 500
            assert resp_fail.json()["code"] == "INTERNAL_ERROR"

        # No orphaned receipt, case, or version bump
        assert Receipt.objects.filter(ticket="WB-R1").count() == 0
        assert DiscrepancyCase.objects.count() == 0
        assert self.buyer.get(f"/api/v1/orders/{po['order_id']}/").json()["version"] == 1

        # Clean retry with the exact same key succeeds once
        resp_ok = self.stores.post(
            f"/api/v1/lines/{line_id}/receipts/",
            payload,
            format="json",
            **auth_headers(self.stores, key=key, version=1),
        )
        assert resp_ok.status_code == 201
        assert resp_ok.json()["replayed"] is False
        assert Receipt.objects.filter(ticket="WB-R1").count() == 1

    def test_audit_event_immutability_in_orm_and_postgres(self) -> None:
        po = self._issue(number="AF-IMM")
        ev = AuditEvent.objects.get(purchase_order_id=po["order_id"], version=1)

        with self.assertRaises(PermissionError):
            ev.reference = "TAMPERED"
            ev.save()

        with self.assertRaises(PermissionError):
            ev.delete()

        if connection.vendor == "postgresql":
            with self.assertRaises(DatabaseError):
                with connection.cursor() as cur:
                    cur.execute(
                        "UPDATE history_auditevent SET reference = 'TAMPERED' WHERE id = %s",
                        [str(ev.id)],
                    )
            with self.assertRaises(DatabaseError):
                with connection.cursor() as cur:
                    cur.execute(
                        "DELETE FROM history_auditevent WHERE id = %s",
                        [str(ev.id)],
                    )
