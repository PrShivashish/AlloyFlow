"""Pure unit tests for Decimal arithmetic, validation, tolerance, and ledger math."""

from decimal import Decimal

from django.test import SimpleTestCase

from apps.core.domain import (
    normalize_ref,
    parse_decimal_kg,
    parse_decimal_pct,
    parse_if_match,
    reject_unknown_fields,
)
from apps.core.errors import DomainError
from apps.reconciliation.domain import (
    compute_allowed_variance_kg,
    compute_closure_blockers,
    compute_ledger_totals,
    compute_net_kg,
    compute_receipt_result,
    compute_variance_kg,
    derive_progress,
    is_out_of_tolerance,
)


class DomainMathUnitTests(SimpleTestCase):
    def test_reference_normalization_and_validation(self) -> None:
        self.assertEqual(normalize_ref("  wb-501  ", field_name="ticket"), "WB-501")
        self.assertEqual(normalize_ref("dc/701_a.2", field_name="challan"), "DC/701_A.2")
        for bad in ["", "   ", "WB 501", "A" * 49, "WB$501", None]:
            with self.assertRaises(DomainError) as exc:
                normalize_ref(bad, field_name="ticket")
            self.assertEqual(exc.exception.code, "INVALID_FIELD")

    def test_decimal_kg_and_pct_strictness(self) -> None:
        self.assertEqual(parse_decimal_kg("5940", field_name="kg"), Decimal("5940.000"))
        self.assertEqual(parse_decimal_kg("5969.999", field_name="kg"), Decimal("5969.999"))
        self.assertEqual(
            parse_decimal_kg("0", field_name="kg", allow_zero=True), Decimal("0.000")
        )

        for bad in [5940.5, True, "0", "-10", "1.2345", "NaN", "Infinity", "abc", None]:
            with self.assertRaises(DomainError):
                parse_decimal_kg(bad, field_name="kg")

        self.assertEqual(parse_decimal_pct("0", field_name="tolerance_pct"), Decimal("0.00"))
        self.assertEqual(parse_decimal_pct("0.5", field_name="tolerance_pct"), Decimal("0.50"))
        self.assertEqual(
            parse_decimal_pct("100.00", field_name="tolerance_pct"), Decimal("100.00")
        )

        for bad_pct in [0.5, "-0.01", "100.01", "0.505", "abc", False]:
            with self.assertRaises(DomainError):
                parse_decimal_pct(bad_pct, field_name="tolerance_pct")

    def test_if_match_parsing(self) -> None:
        from types import SimpleNamespace

        def req(val: str | None) -> SimpleNamespace:
            return SimpleNamespace(headers={} if val is None else {"If-Match": val})

        self.assertEqual(parse_if_match(req('"1"')), 1)
        self.assertEqual(parse_if_match(req('"42"')), 42)

        with self.assertRaises(DomainError) as missing:
            parse_if_match(req(None))
        self.assertEqual(missing.exception.status_code, 428)
        self.assertEqual(missing.exception.code, "MISSING_IF_MATCH")

        for malformed in ["1", 'W/"1"', "*", '"0"', '"-2"', '"1", "2"', '"abc"']:
            with self.assertRaises(DomainError) as exc:
                parse_if_match(req(malformed))
            self.assertEqual(exc.exception.status_code, 400)

    def test_reject_unknown_fields(self) -> None:
        self.assertEqual(reject_unknown_fields({"a": 1}, frozenset({"a", "b"})), {"a": 1})
        with self.assertRaises(DomainError) as exc:
            reject_unknown_fields({"a": 1, "net_kg": "5940.000"}, frozenset({"a"}))
        self.assertEqual(exc.exception.code, "INVALID_FIELD")

    def test_tolerance_boundaries_t06(self) -> None:
        declared = Decimal("6000.000")
        tol = Decimal("0.50")
        self.assertEqual(compute_allowed_variance_kg(declared, tol), Decimal("30.000"))

        # Exact boundaries stay in tolerance
        self.assertFalse(is_out_of_tolerance(Decimal("-30.000"), declared, tol))
        self.assertFalse(is_out_of_tolerance(Decimal("30.000"), declared, tol))

        # 0.001 kg beyond boundary triggers case
        self.assertTrue(is_out_of_tolerance(Decimal("-30.001"), declared, tol))
        self.assertTrue(is_out_of_tolerance(Decimal("30.001"), declared, tol))

        # Zero tolerance flags any non-zero variance
        self.assertFalse(is_out_of_tolerance(Decimal("0.000"), declared, Decimal("0.00")))
        self.assertTrue(is_out_of_tolerance(Decimal("-0.001"), declared, Decimal("0.00")))
        self.assertTrue(is_out_of_tolerance(Decimal("0.001"), declared, Decimal("0.00")))

    def test_af1042_ledger_math_conservation(self) -> None:
        ordered = Decimal("10000.000")
        net1 = compute_net_kg(Decimal("23940.000"), Decimal("18000.000"))
        var1 = compute_variance_kg(net1, Decimal("6000.000"))
        self.assertEqual(net1, Decimal("5940.000"))
        self.assertEqual(var1, Decimal("-60.000"))

        # After WB-501 posted (pending)
        t1 = compute_ledger_totals(ordered, [(net1, None, None)])
        self.assertEqual(t1.pending_kg, Decimal("5940.000"))
        self.assertEqual(t1.accepted_kg, Decimal("0.000"))
        self.assertEqual(t1.outstanding_kg, Decimal("10000.000"))
        self.assertEqual(t1.receivable_kg, Decimal("4060.000"))
        self.assertEqual(
            derive_progress(
                status="OPEN",
                ordered_kg=ordered,
                received_kg=t1.received_kg,
                accepted_kg=t1.accepted_kg,
                pending_kg=t1.pending_kg,
            ),
            "INSPECTION_PENDING",
        )

        # After QC-71 (5840 accepted, 100 rejected)
        self.assertEqual(compute_receipt_result(Decimal("5840.000"), Decimal("100.000")), "MIXED")
        t2 = compute_ledger_totals(ordered, [(net1, Decimal("5840.000"), Decimal("100.000"))])
        self.assertEqual(t2.received_kg, Decimal("5940.000"))
        self.assertEqual(t2.accepted_kg, Decimal("5840.000"))
        self.assertEqual(t2.rejected_kg, Decimal("100.000"))
        self.assertEqual(t2.pending_kg, Decimal("0.000"))
        self.assertEqual(t2.outstanding_kg, Decimal("4160.000"))
        self.assertEqual(t2.receivable_kg, Decimal("4160.000"))

        # After WB-502 & QC-72
        t3 = compute_ledger_totals(
            ordered,
            [
                (net1, Decimal("5840.000"), Decimal("100.000")),
                (Decimal("4160.000"), Decimal("4160.000"), Decimal("0.000")),
            ],
        )
        self.assertEqual(t3.received_kg, Decimal("10100.000"))
        self.assertEqual(t3.accepted_kg, Decimal("10000.000"))
        self.assertEqual(t3.rejected_kg, Decimal("100.000"))
        self.assertEqual(t3.pending_kg, Decimal("0.000"))
        self.assertEqual(t3.outstanding_kg, Decimal("0.000"))
        self.assertEqual(t3.receivable_kg, Decimal("0.000"))
        self.assertEqual(
            compute_closure_blockers(
                status="OPEN",
                is_issuer=True,
                ordered_kg=ordered,
                accepted_kg=t3.accepted_kg,
                pending_kg=t3.pending_kg,
                open_case_count=2,
            ),
            ["2 discrepancy cases remain open."],
        )
