"""Real PostgreSQL multi-connection concurrency tests for T09, T11, and T20."""

import threading
from concurrent.futures import ThreadPoolExecutor

from django.db import connection, connections
from django.test import TransactionTestCase

from apps.history.models import AuditEvent
from apps.receiving.models import Receipt
from apps.reconciliation.models import DiscrepancyCase
from tests.factories import auth_headers, create_two_plant_fixtures, login_client, new_key


class PostgresConcurrencyTests(TransactionTestCase):
    def setUp(self) -> None:
        self.assertEqual(
            connection.vendor,
            "postgresql",
            "Concurrency tests MUST run on PostgreSQL, not SQLite.",
        )
        self.east, _ = create_two_plant_fixtures()
        buyer = login_client(self.east.buyer1.user.username, self.east.password)
        resp = buyer.post(
            "/api/v1/orders/",
            {
                "number": "AF-RACE",
                "supplier_id": str(self.east.supplier_orion.id),
                "material_id": str(self.east.material_msa.id),
                "ordered_kg": "1000.000",
                "due_date": "2026-12-31",
                "tolerance_pct": "0.50",
            },
            format="json",
            **auth_headers(buyer, key=new_key("race-po")),
        )
        assert resp.status_code == 201
        self.po_id = resp.json()["order_id"]
        self.line_id = resp.json()["line_id"]

    def test_t09_concurrent_600kg_receipts_against_1000kg_line(self) -> None:
        barrier = threading.Barrier(2)

        def submit_receipt(idx: int):
            try:
                client = login_client(self.east.stores.user.username, self.east.password)
                barrier.wait(timeout=10)
                resp = client.post(
                    f"/api/v1/lines/{self.line_id}/receipts/",
                    {
                        "challan": f"DC-R{idx}",
                        "ticket": f"WB-R{idx}",
                        "lot": f"L-R{idx}",
                        "declared_kg": "600.000",
                        "gross_kg": "1600.000",
                        "tare_kg": "1000.000",
                    },
                    format="json",
                    **auth_headers(client, key=new_key(f"race-{idx}"), version=1),
                )
                return resp.status_code, resp.json()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(submit_receipt, [1, 2]))

        statuses = sorted(r[0] for r in results)
        assert statuses == [201, 412], f"Expected [201, 412], got {results}"

        loser = next(r[1] for r in results if r[0] == 412)
        assert loser["code"] == "STALE_VERSION"

        # Retry loser at fresh v2 -> blocked by CAPACITY_EXCEEDED (excess 200.000 kg)
        stores = login_client(self.east.stores.user.username, self.east.password)
        retry = stores.post(
            f"/api/v1/lines/{self.line_id}/receipts/",
            {
                "challan": "DC-RETRY",
                "ticket": "WB-RETRY",
                "lot": "L-RETRY",
                "declared_kg": "600.000",
                "gross_kg": "1600.000",
                "tare_kg": "1000.000",
            },
            format="json",
            **auth_headers(stores, key=new_key("retry"), version=2),
        )
        assert retry.status_code == 409
        assert retry.json()["code"] == "CAPACITY_EXCEEDED"
        assert retry.json()["details"]["excess_kg"] == "200.000"

        # Database reflects exactly 600 kg pending, 400 kg receivable, 2 audit events
        assert Receipt.objects.filter(line_id=self.line_id).count() == 1
        detail = stores.get(f"/api/v1/orders/{self.po_id}/").json()
        assert detail["pending_kg"] == "600.000"
        assert detail["receivable_kg"] == "400.000"
        assert list(
            AuditEvent.objects.filter(purchase_order_id=self.po_id)
            .order_by("version")
            .values_list("version", flat=True)
        ) == [1, 2]

    def test_t11_concurrent_competing_inspections(self) -> None:
        stores = login_client(self.east.stores.user.username, self.east.password)
        rec = stores.post(
            f"/api/v1/lines/{self.line_id}/receipts/",
            {
                "challan": "DC-QA",
                "ticket": "WB-QA",
                "lot": "L-QA",
                "declared_kg": "600.000",
                "gross_kg": "1600.000",
                "tare_kg": "1000.000",
            },
            format="json",
            **auth_headers(stores, key=new_key("qa-rec"), version=1),
        )
        assert rec.status_code == 201
        receipt_id = rec.json()["resource_id"]

        barrier = threading.Barrier(2)
        keys = [new_key("qa-1"), new_key("qa-2")]

        def submit_inspection(idx: int):
            try:
                client = login_client(self.east.qa.user.username, self.east.password)
                barrier.wait(timeout=10)
                resp = client.post(
                    f"/api/v1/receipts/{receipt_id}/inspection/",
                    {
                        "evidence_ref": f"QC-{idx}",
                        "accepted_kg": "500.000",
                        "rejection_code": "MIXED_MATERIAL",
                        "note": f"Decision {idx}",
                    },
                    format="json",
                    **auth_headers(client, key=keys[idx], version=2),
                )
                return resp.status_code, resp.json(), keys[idx]
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(submit_inspection, [0, 1]))

        statuses = sorted(r[0] for r in results)
        assert statuses == [201, 412], f"Expected [201, 412], got {results}"
        winner_status, winner_body, winner_key = next(r for r in results if r[0] == 201)
        assert winner_status == 201
        assert DiscrepancyCase.objects.filter(receipt_id=receipt_id, kind="QUALITY").count() == 1

        # Replay winner with same key -> 200 replayed: true
        qa = login_client(self.east.qa.user.username, self.east.password)
        winner_idx = keys.index(winner_key)
        replay = qa.post(
            f"/api/v1/receipts/{receipt_id}/inspection/",
            {
                "evidence_ref": f"QC-{winner_idx}",
                "accepted_kg": "500.000",
                "rejection_code": "MIXED_MATERIAL",
                "note": f"Decision {winner_idx}",
            },
            format="json",
            **auth_headers(qa, key=winner_key, version=2),
        )
        assert replay.status_code == 200
        assert replay.json()["replayed"] is True
        assert replay.json()["resource_id"] == winner_body["resource_id"]

        # New decision after refresh -> 409 ALREADY_INSPECTED
        dup = qa.post(
            f"/api/v1/receipts/{receipt_id}/inspection/",
            {"evidence_ref": "QC-NEW", "accepted_kg": "600.000", "note": ""},
            format="json",
            **auth_headers(qa, key=new_key("qa-new"), version=3),
        )
        assert dup.status_code == 409
        assert dup.json()["code"] == "ALREADY_INSPECTED"

    def test_t20_simultaneous_identical_idempotency_key(self) -> None:
        shared_key = new_key("same-key")
        payload = {
            "challan": "DC-IDEM",
            "ticket": "WB-IDEM",
            "lot": "L-IDEM",
            "declared_kg": "500.000",
            "gross_kg": "1500.000",
            "tare_kg": "1000.000",
        }
        barrier = threading.Barrier(2)

        def submit_same(_idx: int):
            try:
                client = login_client(self.east.stores.user.username, self.east.password)
                barrier.wait(timeout=10)
                resp = client.post(
                    f"/api/v1/lines/{self.line_id}/receipts/",
                    payload,
                    format="json",
                    **auth_headers(client, key=shared_key, version=1),
                )
                return resp.status_code, resp.json()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(submit_same, [1, 2]))

        statuses = sorted(r[0] for r in results)
        assert statuses == [200, 201], f"Expected [200, 201], got {results}"
        created = next(r[1] for r in results if r[0] == 201)
        replayed = next(r[1] for r in results if r[0] == 200)
        assert created["replayed"] is False
        assert replayed["replayed"] is True
        assert replayed["resource_id"] == created["resource_id"]
        assert replayed["version"] == created["version"] == 2
        assert Receipt.objects.filter(line_id=self.line_id).count() == 1
        assert list(
            AuditEvent.objects.filter(purchase_order_id=self.po_id)
            .order_by("version")
            .values_list("version", flat=True)
        ) == [1, 2]
