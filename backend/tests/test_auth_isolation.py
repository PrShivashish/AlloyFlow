"""Acceptance tests T01 (Auth/CSRF/Rate limit), T02 (Role Matrix), T03 (Cross-Org Isolation)."""

from django.test import TestCase, override_settings

from tests.factories import (
    auth_headers,
    create_two_plant_fixtures,
    login_client,
    make_csrf_client,
    new_key,
)


@override_settings(ALLOYFLOW_LOGIN_RATE_LIMIT=5, ALLOYFLOW_LOGIN_RATE_WINDOW_SECONDS=300)
class AuthRoleAndIsolationTests(TestCase):
    def setUp(self) -> None:
        self.east, self.west = create_two_plant_fixtures()

    def _issue_order(self, client, bundle, number="AF-1042", ordered_kg="10000.000"):
        resp = client.post(
            "/api/v1/orders/",
            {
                "number": number,
                "supplier_id": str(bundle.supplier_orion.id),
                "material_id": str(bundle.material_msa.id),
                "ordered_kg": ordered_kg,
                "due_date": "2026-12-31",
                "tolerance_pct": "0.50",
            },
            format="json",
            **auth_headers(client, key=new_key("po")),
        )
        assert resp.status_code == 201, resp.content
        return resp.json()

    def test_t01_auth_csrf_logout_and_rate_limit(self) -> None:
        anon = make_csrf_client()

        # Unauthenticated business read
        r_orders = anon.get("/api/v1/orders/")
        assert r_orders.status_code == 401
        assert r_orders.json()["code"] == "AUTH_REQUIRED"

        # Missing CSRF on login
        resp_no_csrf = anon.post(
            "/api/v1/session/login/",
            {"username": self.east.buyer1.user.username, "password": self.east.password},
            format="json",
        )
        assert resp_no_csrf.status_code == 403
        assert resp_no_csrf.json()["code"] == "CSRF_FAILED"

        # Invalid login returns generic message
        csrf = anon.cookies["csrftoken"].value
        bad_login = anon.post(
            "/api/v1/session/login/",
            {"username": self.east.buyer1.user.username, "password": "wrong-password-123"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        assert bad_login.status_code == 401
        assert bad_login.json()["code"] == "INVALID_CREDENTIALS"

        # Valid login works, then logout invalidates session
        authed = login_client(self.east.buyer1.user.username, self.east.password)
        assert authed.get("/api/v1/orders/").status_code == 200
        logout_resp = authed.post(
            "/api/v1/session/logout/",
            {},
            format="json",
            **auth_headers(authed),
        )
        assert logout_resp.status_code == 200
        assert logout_resp.json()["authenticated"] is False
        assert authed.get("/api/v1/orders/").status_code == 401

        # Deactivated user denied immediately
        self.east.buyer2.is_active = False
        self.east.buyer2.save(update_fields=["is_active"])
        deact_client = make_csrf_client()
        deact_login = deact_client.post(
            "/api/v1/session/login/",
            {"username": self.east.buyer2.user.username, "password": self.east.password},
            format="json",
            HTTP_X_CSRFTOKEN=deact_client.cookies["csrftoken"].value,
        )
        assert deact_login.status_code == 401
        assert deact_login.json()["code"] == "INVALID_CREDENTIALS"

        # Login rate limit triggers 429 with Retry-After
        throttle_client = make_csrf_client()
        t_csrf = throttle_client.cookies["csrftoken"].value
        for _ in range(5):
            r = throttle_client.post(
                "/api/v1/session/login/",
                {"username": "nobody.rate", "password": "wrong-password"},
                format="json",
                HTTP_X_CSRFTOKEN=t_csrf,
            )
            assert r.status_code == 401
        limited = throttle_client.post(
            "/api/v1/session/login/",
            {"username": "nobody.rate", "password": "wrong-password"},
            format="json",
            HTTP_X_CSRFTOKEN=t_csrf,
        )
        assert limited.status_code == 429
        assert limited.json()["code"] == "RATE_LIMITED"
        assert "Retry-After" in limited.headers

    def test_t02_role_matrix_and_issuer_ownership(self) -> None:
        b1 = login_client(self.east.buyer1.user.username, self.east.password)
        b2 = login_client(self.east.buyer2.user.username, self.east.password)
        st = login_client(self.east.stores.user.username, self.east.password)
        qa = login_client(self.east.qa.user.username, self.east.password)

        # STORES and QA cannot issue POs
        for cli in (st, qa):
            r = cli.post(
                "/api/v1/orders/",
                {
                    "number": "NOPE-1",
                    "supplier_id": str(self.east.supplier_orion.id),
                    "material_id": str(self.east.material_msa.id),
                    "ordered_kg": "1000.000",
                    "due_date": "2026-12-31",
                    "tolerance_pct": "0.50",
                },
                format="json",
                **auth_headers(cli, key=new_key("deny")),
            )
            assert r.status_code == 403
            assert r.json()["code"] == "ROLE_DENIED"

        created = self._issue_order(b1, self.east)
        po_id, line_id = created["order_id"], created["line_id"]

        # BUYER and QA cannot post receipt
        for cli in (b1, qa):
            r = cli.post(
                f"/api/v1/lines/{line_id}/receipts/",
                {
                    "challan": "DC-1",
                    "ticket": "WB-1",
                    "lot": "L-1",
                    "declared_kg": "1000.000",
                    "gross_kg": "2000.000",
                    "tare_kg": "1000.000",
                },
                format="json",
                **auth_headers(cli, key=new_key("deny-r"), version=1),
            )
            assert r.status_code == 403
            assert r.json()["code"] == "ROLE_DENIED"

        # STORES posts WB-501 triggering WEIGHT case
        r_rec = st.post(
            f"/api/v1/lines/{line_id}/receipts/",
            {
                "challan": "DC-701",
                "ticket": "WB-501",
                "lot": "L-71",
                "declared_kg": "6000.000",
                "gross_kg": "23940.000",
                "tare_kg": "18000.000",
            },
            format="json",
            **auth_headers(st, key=new_key("wb"), version=1),
        )
        assert r_rec.status_code == 201
        receipt_id = r_rec.json()["resource_id"]
        case_id = r_rec.json()["case_ids"][0]

        # BUYER and STORES cannot inspect
        for cli in (b1, st):
            r = cli.post(
                f"/api/v1/receipts/{receipt_id}/inspection/",
                {"evidence_ref": "QC-1", "accepted_kg": "5940.000", "note": "ok"},
                format="json",
                **auth_headers(cli, key=new_key("deny-q"), version=2),
            )
            assert r.status_code == 403
            assert r.json()["code"] == "ROLE_DENIED"

        # Second buyer, STORES, and QA cannot resolve issuer's case or close PO
        for cli in (b2, st, qa):
            r_res = cli.post(
                f"/api/v1/cases/{case_id}/resolve/",
                {"outcome": "EXPLAINED", "evidence_ref": "EV-1", "note": "Attempt"},
                format="json",
                **auth_headers(cli, key=new_key("deny-c"), version=2),
            )
            assert r_res.status_code == 403
            assert r_res.json()["code"] == "ROLE_DENIED"

            r_close = cli.post(
                f"/api/v1/orders/{po_id}/close/",
                {},
                format="json",
                **auth_headers(cli, key=new_key("deny-cl"), version=2),
            )
            assert r_close.status_code == 403
            assert r_close.json()["code"] == "ROLE_DENIED"

        # Version did not advance from any denied attempts
        assert b1.get(f"/api/v1/orders/{po_id}/").json()["version"] == 2

    def test_t03_cross_organization_isolation(self) -> None:
        east_b = login_client(self.east.buyer1.user.username, self.east.password)
        west_b = login_client(self.west.buyer1.user.username, self.west.password)
        west_s = login_client(self.west.stores.user.username, self.west.password)
        west_q = login_client(self.west.qa.user.username, self.west.password)

        # Create order in West using overlapping number AF-1042
        w_po = self._issue_order(west_b, self.west, number="AF-1042")
        w_po_id, w_line_id = w_po["order_id"], w_po["line_id"]
        w_rec = west_s.post(
            f"/api/v1/lines/{w_line_id}/receipts/",
            {
                "challan": "DC-701",
                "ticket": "WB-501",
                "lot": "L-71",
                "declared_kg": "6000.000",
                "gross_kg": "23940.000",
                "tare_kg": "18000.000",
            },
            format="json",
            **auth_headers(west_s, key=new_key("w-wb"), version=1),
        )
        assert w_rec.status_code == 201
        w_receipt_id = w_rec.json()["resource_id"]
        w_case_id = w_rec.json()["case_ids"][0]

        # East list & search see zero West orders
        assert east_b.get("/api/v1/orders/?q=AF-1042").json()["count"] == 0

        # East gets identical 404 NOT_FOUND for every West resource path
        for path in (
            f"/api/v1/orders/{w_po_id}/",
            f"/api/v1/orders/{w_po_id}/receipts/",
            f"/api/v1/orders/{w_po_id}/cases/",
            f"/api/v1/orders/{w_po_id}/events/",
        ):
            r_foreign = east_b.get(path)
            assert r_foreign.status_code == 404
            assert r_foreign.json()["code"] == "NOT_FOUND"

        # East cannot supply West supplier_id or material_id (same response as absent/inactive)
        bad_fk = east_b.post(
            "/api/v1/orders/",
            {
                "number": "AF-9999",
                "supplier_id": str(self.west.supplier_orion.id),
                "material_id": str(self.east.material_msa.id),
                "ordered_kg": "1000.000",
                "due_date": "2026-12-31",
                "tolerance_pct": "0.50",
            },
            format="json",
            **auth_headers(east_b, key=new_key("fk")),
        )
        assert bad_fk.status_code == 400
        assert bad_fk.json()["code"] == "INVALID_FIELD"

        # East stores/QA/buyer cannot mutate West targets
        east_s = login_client(self.east.stores.user.username, self.east.password)
        east_q = login_client(self.east.qa.user.username, self.east.password)
        assert (
            east_s.post(
                f"/api/v1/lines/{w_line_id}/receipts/",
                {
                    "challan": "DC-X",
                    "ticket": "WB-X",
                    "lot": "L-X",
                    "declared_kg": "100.000",
                    "gross_kg": "200.000",
                    "tare_kg": "100.000",
                },
                format="json",
                **auth_headers(east_s, key=new_key("x-r"), version=2),
            ).status_code
            == 404
        )
        assert (
            east_q.post(
                f"/api/v1/receipts/{w_receipt_id}/inspection/",
                {"evidence_ref": "QC-X", "accepted_kg": "100.000", "note": ""},
                format="json",
                **auth_headers(east_q, key=new_key("x-q"), version=2),
            ).status_code
            == 404
        )
        assert (
            east_b.post(
                f"/api/v1/cases/{w_case_id}/resolve/",
                {"outcome": "EXPLAINED", "evidence_ref": "EV-X", "note": "cross"},
                format="json",
                **auth_headers(east_b, key=new_key("x-c"), version=2),
            ).status_code
            == 404
        )
        assert (
            east_b.post(
                f"/api/v1/orders/{w_po_id}/close/",
                {},
                format="json",
                **auth_headers(east_b, key=new_key("x-cl"), version=2),
            ).status_code
            == 404
        )

        # Replay after deactivation fails with 401
        w_key = new_key("replay-check")
        w_q_resp = west_q.post(
            f"/api/v1/receipts/{w_receipt_id}/inspection/",
            {"evidence_ref": "QC-W1", "accepted_kg": "5940.000", "note": ""},
            format="json",
            **auth_headers(west_q, key=w_key, version=2),
        )
        assert w_q_resp.status_code == 201
        self.west.qa.is_active = False
        self.west.qa.save(update_fields=["is_active"])
        replay_after = west_q.post(
            f"/api/v1/receipts/{w_receipt_id}/inspection/",
            {"evidence_ref": "QC-W1", "accepted_kg": "5940.000", "note": ""},
            format="json",
            **auth_headers(west_q, key=w_key, version=2),
        )
        assert replay_after.status_code == 401
