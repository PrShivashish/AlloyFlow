"""Query count regression test ensuring no N+1 on GET /api/v1/orders/."""

from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext

from tests.factories import auth_headers, create_two_plant_fixtures, login_client, new_key


class OrdersListQueryCountTests(TestCase):
    def setUp(self) -> None:
        self.east, _ = create_two_plant_fixtures()
        self.buyer = login_client(self.east.buyer1.user.username, self.east.password)
        self.stores = login_client(self.east.stores.user.username, self.east.password)

    def _create_orders(self, start: int, count: int) -> None:
        for i in range(start, start + count):
            po = self.buyer.post(
                "/api/v1/orders/",
                {
                    "number": f"AF-PERF-{i:03d}",
                    "supplier_id": str(self.east.supplier_orion.id),
                    "material_id": str(self.east.material_msa.id),
                    "ordered_kg": "10000.000",
                    "due_date": "2026-12-31",
                    "tolerance_pct": "0.50",
                },
                format="json",
                **auth_headers(self.buyer, key=new_key(f"p-{i}")),
            )
            assert po.status_code == 201
            line_id = po.json()["line_id"]
            rec = self.stores.post(
                f"/api/v1/lines/{line_id}/receipts/",
                {
                    "challan": f"DC-P{i}",
                    "ticket": f"WB-P{i}",
                    "lot": f"L-P{i}",
                    "declared_kg": "2000.000",
                    "gross_kg": "19900.000",
                    "tare_kg": "18000.000",
                },
                format="json",
                **auth_headers(self.stores, key=new_key(f"pr-{i}"), version=1),
            )
            assert rec.status_code == 201

    def test_orders_list_query_count_constant_with_scale(self) -> None:
        self._create_orders(1, 3)
        with CaptureQueriesContext(connection) as ctx_small:
            r1 = self.buyer.get("/api/v1/orders/?page_size=25")
            assert r1.status_code == 200 and r1.json()["count"] == 3

        self._create_orders(4, 17)
        with CaptureQueriesContext(connection) as ctx_large:
            r2 = self.buyer.get("/api/v1/orders/?page_size=25")
            assert r2.status_code == 200 and r2.json()["count"] == 20

        # Query count must NOT grow with number of orders returned
        assert len(ctx_large) == len(ctx_small), (
            f"Possible N+1 query growth: 3 orders={len(ctx_small)}, 20 orders={len(ctx_large)}"
        )
