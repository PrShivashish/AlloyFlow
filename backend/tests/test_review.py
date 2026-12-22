"""Regression coverage for order reads, receipt decisions and authorization boundaries."""

from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from django.db import connections
from django.test import TestCase, TransactionTestCase

from apps.core.errors import DomainError
from apps.identity.auth import recheck_active_membership
from apps.identity.models import Membership
from apps.reconciliation.selectors import get_order_detail_payload
from tests.factories import auth_headers, create_two_plant_fixtures, login_client, new_key


class OrderScenario:
    def setUp(self):
        super().setUp()
        self.east, self.west = create_two_plant_fixtures()
        e = self.east
        self.buyer = login_client(e.buyer1.user.username, e.password)
        self.stores = login_client(e.stores.user.username, e.password)
        self.qa = login_client(e.qa.user.username, e.password)
        self.terms = {
            "number": "PO-R1",
            "supplier_id": str(e.supplier_orion.pk),
            "material_id": str(e.material_msa.pk),
            "ordered_kg": "100",
            "due_date": "2027-01-01",
            "tolerance_pct": "0.50",
        }
        self.orders = "/api/v1/orders/"
        order = self.post(self.buyer, self.orders, self.terms, None, 201)
        self.detail = f"{self.orders}{order['order_id']}/"
        self.receipts = f"/api/v1/lines/{order['line_id']}/receipts/"

    def post(self, client, url, data, version, expected):
        res = client.post(
            url, data, format="json", **auth_headers(client, key=new_key(), version=version)
        )
        self.assertEqual(res.status_code, expected, res.content)
        return res.json()

    def receive(self, version=1, weight=100):
        return self.post(
            self.stores,
            self.receipts,
            {
                "ticket": f"TKT-{version}",
                "lot": "BATCH-Z9",
                "challan": f"DC-{version}",
                "gross_kg": str(1000 + weight),
                "tare_kg": "1000",
                "declared_kg": str(weight),
            },
            version,
            201,
        )


class ReviewTests(OrderScenario, TestCase):
    def test_lot_search_deduplicates_and_respects_plant(self):
        self.receive(1, 50)
        self.receive(2, 50)
        query = {"q": "batch-z9"}
        found = self.buyer.get(self.orders, query).json()
        self.assertEqual(found["count"], 1)
        self.assertEqual(found["results"][0]["received_kg"], "100.000")
        other = login_client(self.west.buyer1.user.username, self.west.password)
        self.assertEqual(other.get(self.orders, query).json()["count"], 0)
        for ref in ("DC-2", "TKT-1"):
            self.assertEqual(self.buyer.get(self.orders, {"q": ref}).json()["count"], 1)

    def test_full_rejection_reopens_capacity_without_claiming_acceptance(self):
        rec = self.receive()
        url = f"/api/v1/receipts/{rec['resource_id']}/inspection/"
        self.post(
            self.qa,
            url,
            {
                "evidence_ref": "QA-1",
                "accepted_kg": "0",
                "rejection_code": "OTHER",
                "note": "Entire load segregated",
            },
            2,
            201,
        )
        data = self.buyer.get(self.detail).json()
        self.assertEqual(data["accepted_kg"], "0.000")
        self.assertEqual(data["receivable_kg"], "100.000")
        self.assertEqual(data["progress"], "AWAITING_RECEIPT")
        self.assertEqual(
            self.buyer.get(self.orders).json()["results"][0]["next_action"],
            "Awaiting replacement load",
        )

    def test_invalid_order_terms_before_commit(self):
        for change in (
            {"ordered_kg": "-1"},
            {"ordered_kg": "0.0001"},
            {"tolerance_pct": "100.01"},
            {"material_id": str(self.west.material_msa.pk)},
        ):
            self.post(
                self.buyer, self.orders, {**self.terms, "number": "PO-R2", **change}, None, 400
            )
        self.assertEqual(self.buyer.get(self.orders).json()["count"], 1)

    def test_invalid_receipt_and_qa_inputs_preserve_version(self):
        for change in ({"declared_kg": "0"}, {"tare_kg": "-1"}):
            self.post(
                self.stores,
                self.receipts,
                {
                    "ticket": "TKT-1",
                    "lot": "LOT1",
                    "challan": "DC-1",
                    "gross_kg": "1100",
                    "tare_kg": "1000",
                    "declared_kg": "100",
                    **change,
                },
                1,
                400,
            )
        rec = self.receive()
        url = f"/api/v1/receipts/{rec['resource_id']}/inspection/"
        for amount in ("-1", "100.001", "1.0001"):
            self.post(self.qa, url, {"accepted_kg": amount, "evidence_ref": "Q1"}, 2, 400)
        self.assertEqual(self.buyer.get(self.detail).json()["version"], 2)

    def test_resolution_needs_evidence_and_does_not_fulfil_order(self):
        rec = self.receive()
        result = self.post(
            self.qa,
            f"/api/v1/receipts/{rec['resource_id']}/inspection/",
            {
                "accepted_kg": "90",
                "evidence_ref": "Q1",
                "rejection_code": "OTHER",
                "note": "Mixed material",
            },
            2,
            201,
        )
        url = f"/api/v1/cases/{result['case_ids'][0]}/resolve/"
        resolution = {"outcome": "EXPLAINED", "note": "Supplier notified"}
        self.post(self.buyer, url, resolution, 3, 400)
        before = self.buyer.get(self.detail).json()
        self.post(self.buyer, url, {**resolution, "evidence_ref": "DOC-1"}, 3, 200)
        after = self.buyer.get(self.detail).json()
        for key in before:
            if key.endswith("_kg"):
                self.assertEqual(before[key], after[key])
        self.assertEqual(after["open_case_count"], 0)
        blocked = self.post(self.buyer, self.detail + "close/", {}, 4, 409)
        self.assertEqual(blocked["code"], "CLOSE_BLOCKED")

    def test_csrf_required_for_authenticated_write_and_relogin(self):
        response = self.buyer.post(
            self.orders,
            {**self.terms, "number": "PO-R2"},
            format="json",
            HTTP_IDEMPOTENCY_KEY=new_key(),
        )
        self.assertEqual(response.status_code, 403)
        self.post(self.buyer, "/api/v1/session/logout/", {}, None, 200)
        self.assertEqual(self.buyer.get(self.orders).status_code, 401)
        again = login_client(self.east.buyer1.user.username, self.east.password)
        self.assertEqual(again.get(self.orders).json()["count"], 1)

    def test_recheck_requires_original_plant(self):
        original = self.east.stores
        Membership.objects.filter(pk=original.pk).update(plant=self.west.plant)
        with self.assertRaises(DomainError):
            recheck_active_membership(original)

    def test_close_twice(self):
        rec = self.receive()
        self.post(
            self.qa,
            f"/api/v1/receipts/{rec['resource_id']}/inspection/",
            {"accepted_kg": "100", "evidence_ref": "Q1"},
            2,
            201,
        )
        self.post(self.buyer, self.detail + "close/", {}, 3, 200)
        self.post(self.buyer, self.detail + "close/", {}, 4, 409)
        self.assertEqual(self.buyer.get(self.detail).json()["version"], 4)


class ReadSnapshotTests(OrderScenario, TransactionTestCase):
    def test_detail_version_and_mass_are_from_one_snapshot(self):
        def commit_receipt():
            try:
                self.receive()
            finally:
                connections.close_all()

        def interleave(po, membership):
            with ThreadPoolExecutor(max_workers=1) as pool:
                pool.submit(commit_receipt).result(timeout=10)
            return get_order_detail_payload(po, membership)

        with patch("apps.purchasing.views.get_order_detail_payload", side_effect=interleave):
            first = self.buyer.get(self.detail).json()
        latest = self.buyer.get(self.detail).json()
        self.assertEqual((first["version"], first["received_kg"]), (1, "0.000"))
        self.assertEqual((latest["version"], latest["received_kg"]), (2, "100.000"))
