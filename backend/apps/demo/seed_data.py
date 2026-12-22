"""Deterministic synthetic demo dataset built strictly through real domain services."""

import uuid
from datetime import timedelta

from django.utils import timezone

from apps.catalog.models import Material, Supplier
from apps.identity.models import Membership, Plant
from apps.purchasing.services import close_order, issue_order
from apps.quality.services import record_inspection
from apps.receiving.services import post_receipt
from apps.reconciliation.services import resolve_case


def _req_id(prefix: str) -> str:
    return f"demo_{prefix}_{uuid.uuid4().hex[:12]}"


def _key(prefix: str) -> str:
    return f"demo-{prefix}-{uuid.uuid4().hex[:16]}"


def _issue(
    *,
    buyer: Membership,
    number: str,
    supplier: Supplier,
    material: Material,
    ordered_kg: str,
    due_date: str,
    tolerance_pct: str,
) -> tuple[uuid.UUID, uuid.UUID, int]:
    payload, _ = issue_order(
        membership=buyer,
        raw_data={
            "number": number,
            "supplier_id": str(supplier.id),
            "material_id": str(material.id),
            "ordered_kg": ordered_kg,
            "due_date": due_date,
            "tolerance_pct": tolerance_pct,
        },
        idempotency_key=_key(f"po-{number}"),
        request_id=_req_id("po"),
    )
    return (
        uuid.UUID(payload["order_id"]),
        uuid.UUID(payload["line_id"]),
        int(payload["version"]),
    )


def _receive(
    *,
    stores: Membership,
    line_id: uuid.UUID,
    version: int,
    challan: str,
    ticket: str,
    lot: str,
    declared_kg: str,
    gross_kg: str,
    tare_kg: str,
) -> tuple[uuid.UUID, list[uuid.UUID], int]:
    payload, _ = post_receipt(
        membership=stores,
        line_id=line_id,
        raw_data={
            "challan": challan,
            "ticket": ticket,
            "lot": lot,
            "declared_kg": declared_kg,
            "gross_kg": gross_kg,
            "tare_kg": tare_kg,
        },
        idempotency_key=_key(f"rcpt-{ticket}"),
        if_match_version=version,
        request_id=_req_id("rcpt"),
    )
    return (
        uuid.UUID(payload["resource_id"]),
        [uuid.UUID(cid) for cid in payload["case_ids"]],
        int(payload["version"]),
    )


def _inspect(
    *,
    qa: Membership,
    receipt_id: uuid.UUID,
    version: int,
    evidence_ref: str,
    accepted_kg: str,
    rejection_code: str | None = None,
    note: str = "",
) -> tuple[list[uuid.UUID], int]:
    raw: dict[str, str | None] = {
        "evidence_ref": evidence_ref,
        "accepted_kg": accepted_kg,
        "rejection_code": rejection_code,
        "note": note,
    }
    payload, _ = record_inspection(
        membership=qa,
        receipt_id=receipt_id,
        raw_data=raw,
        idempotency_key=_key(f"qa-{evidence_ref}"),
        if_match_version=version,
        request_id=_req_id("qa"),
    )
    return [uuid.UUID(cid) for cid in payload["case_ids"]], int(payload["version"])


def _resolve(
    *,
    buyer: Membership,
    case_id: uuid.UUID,
    version: int,
    outcome: str,
    evidence_ref: str,
    note: str,
) -> int:
    payload, _ = resolve_case(
        membership=buyer,
        case_id=case_id,
        raw_data={
            "outcome": outcome,
            "evidence_ref": evidence_ref,
            "note": note,
        },
        idempotency_key=_key(f"res-{evidence_ref}"),
        if_match_version=version,
        request_id=_req_id("res"),
    )
    return int(payload["version"])


def _close(*, buyer: Membership, order_id: uuid.UUID, version: int) -> int:
    payload, _ = close_order(
        membership=buyer,
        order_id=order_id,
        raw_data={},
        idempotency_key=_key(f"cls-{order_id.hex[:8]}"),
        if_match_version=version,
        request_id=_req_id("cls"),
    )
    return int(payload["version"])


def seed_demo_workspace(
    *,
    plant: Plant,
    buyer: Membership,
    stores: Membership,
    qa: Membership,
) -> None:
    """Populate a fresh demo plant with 4 suppliers, 6 materials, and 12 real orders."""
    today = timezone.localdate()

    def due(days: int) -> str:
        return (today + timedelta(days=days)).isoformat()

    # 4 synthetic suppliers
    sup_orion = Supplier.objects.create(
        plant=plant, code="ORION", name="Orion Recyclers", is_active=True
    )
    sup_bharat = Supplier.objects.create(
        plant=plant, code="BHARAT", name="Bharat Ferro Alloys", is_active=True
    )
    sup_kalinga = Supplier.objects.create(
        plant=plant, code="KALINGA", name="Kalinga Metals", is_active=True
    )
    sup_deccan = Supplier.objects.create(
        plant=plant, code="DECCAN", name="Deccan Foundry Inputs", is_active=True
    )

    # 6 synthetic materials
    mat_msa = Material.objects.create(
        plant=plant,
        code="MS-A",
        name="Baled steel scrap",
        grade="MS-A",
        spec_ref="AF-SPEC-01",
        spec_revision=3,
        is_active=True,
    )
    mat_cib = Material.objects.create(
        plant=plant,
        code="CI-B",
        name="Cast iron scrap",
        grade="CI-B",
        spec_ref="AF-SPEC-02",
        spec_revision=2,
        is_active=True,
    )
    mat_fesi = Material.objects.create(
        plant=plant,
        code="FeSi-75",
        name="Ferro silicon",
        grade="FeSi-75",
        spec_ref="AF-SPEC-03",
        spec_revision=4,
        is_active=True,
    )
    mat_femn = Material.objects.create(
        plant=plant,
        code="FeMn-HC",
        name="Ferro manganese",
        grade="FeMn-HC",
        spec_ref="AF-SPEC-04",
        spec_revision=2,
        is_active=True,
    )
    mat_cpc = Material.objects.create(
        plant=plant,
        code="CPC-98",
        name="Carbon additive",
        grade="CPC-98",
        spec_ref="AF-SPEC-05",
        spec_revision=1,
        is_active=True,
    )
    mat_pifg = Material.objects.create(
        plant=plant,
        code="PI-FG",
        name="Pig iron",
        grade="PI-FG",
        spec_ref="AF-SPEC-06",
        spec_revision=2,
        is_active=True,
    )

    # 1. AF-1042 — CLOSED showcase storyboard: 10,100 / 10,000 / 100 / 0 / 0 / v8
    po_id, line_id, ver = _issue(
        buyer=buyer,
        number="AF-1042",
        supplier=sup_orion,
        material=mat_msa,
        ordered_kg="10000",
        due_date=due(-2),
        tolerance_pct="0.50",
    )
    rcpt_id, w_cases, ver = _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-501",
        ticket="WB-501",
        lot="LOT-26A",
        declared_kg="6000",
        gross_kg="14940",
        tare_kg="9000",
    )
    q_cases, ver = _inspect(
        qa=qa,
        receipt_id=rcpt_id,
        version=ver,
        evidence_ref="LAB-501",
        accepted_kg="5840",
        rejection_code="MIXED_MATERIAL",
        note="100 kg segregated non-conforming scrap.",
    )
    rcpt_id2, _, ver = _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-502",
        ticket="WB-502",
        lot="LOT-26B",
        declared_kg="4160",
        gross_kg="13160",
        tare_kg="9000",
    )
    _, ver = _inspect(
        qa=qa,
        receipt_id=rcpt_id2,
        version=ver,
        evidence_ref="LAB-502",
        accepted_kg="4160",
    )
    ver = _resolve(
        buyer=buyer,
        case_id=w_cases[0],
        version=ver,
        outcome="EXPLAINED",
        evidence_ref="CR-501",
        note="Supplier credit note matched 60 kg weighbridge variance.",
    )
    ver = _resolve(
        buyer=buyer,
        case_id=q_cases[0],
        version=ver,
        outcome="REPLACED",
        evidence_ref="RPL-502",
        note="Replacement material received and accepted on WB-502.",
    )
    _close(buyer=buyer, order_id=po_id, version=ver)

    # 2. AF-1048 — OPEN, awaiting first receipt (ideal for Stores demo action)
    _issue(
        buyer=buyer,
        number="AF-1048",
        supplier=sup_orion,
        material=mat_msa,
        ordered_kg="10000",
        due_date=due(10),
        tolerance_pct="0.50",
    )

    # 3. AF-1051 — OPEN, pending QA inspection with open WEIGHT case (ideal for QA demo action)
    _, line_id, ver = _issue(
        buyer=buyer,
        number="AF-1051",
        supplier=sup_deccan,
        material=mat_cib,
        ordered_kg="6000",
        due_date=due(6),
        tolerance_pct="0.50",
    )
    _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-601",
        ticket="WB-601",
        lot="LOT-601A",
        declared_kg="6000",
        gross_kg="14940",
        tare_kg="9000",
    )

    # 4. AF-1054 — OPEN, fulfilled mass with 2 unresolved cases blocking closure (Buyer action)
    _, line_id, ver = _issue(
        buyer=buyer,
        number="AF-1054",
        supplier=sup_bharat,
        material=mat_fesi,
        ordered_kg="5000",
        due_date=due(3),
        tolerance_pct="1.00",
    )
    rcpt_id, _, ver = _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-611",
        ticket="WB-611",
        lot="LOT-611A",
        declared_kg="3000",
        gross_kg="11940",
        tare_kg="9000",
    )
    _, ver = _inspect(
        qa=qa,
        receipt_id=rcpt_id,
        version=ver,
        evidence_ref="LAB-611",
        accepted_kg="2740",
        rejection_code="OFF_GRADE",
        note="200 kg below Si 72% specification threshold.",
    )
    rcpt_id2, _, ver = _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-612",
        ticket="WB-612",
        lot="LOT-612B",
        declared_kg="2260",
        gross_kg="11260",
        tare_kg="9000",
    )
    _inspect(
        qa=qa,
        receipt_id=rcpt_id2,
        version=ver,
        evidence_ref="LAB-612",
        accepted_kg="2260",
    )

    # 5. AF-1055 — OPEN, partially accepted
    _, line_id, ver = _issue(
        buyer=buyer,
        number="AF-1055",
        supplier=sup_bharat,
        material=mat_femn,
        ordered_kg="8000",
        due_date=due(14),
        tolerance_pct="0.75",
    )
    rcpt_id, _, ver = _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-621",
        ticket="WB-621",
        lot="LOT-621A",
        declared_kg="3500",
        gross_kg="12500",
        tare_kg="9000",
    )
    _inspect(
        qa=qa,
        receipt_id=rcpt_id,
        version=ver,
        evidence_ref="LAB-621",
        accepted_kg="3500",
    )

    # 6. AF-1056 — OPEN, awaiting first receipt
    _issue(
        buyer=buyer,
        number="AF-1056",
        supplier=sup_kalinga,
        material=mat_cpc,
        ordered_kg="4500",
        due_date=due(18),
        tolerance_pct="0.50",
    )

    # 7. AF-1057 — OPEN, pending QA inspection
    _, line_id, ver = _issue(
        buyer=buyer,
        number="AF-1057",
        supplier=sup_kalinga,
        material=mat_pifg,
        ordered_kg="12000",
        due_date=due(9),
        tolerance_pct="0.50",
    )
    _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-631",
        ticket="WB-631",
        lot="LOT-631A",
        declared_kg="6000",
        gross_kg="15000",
        tare_kg="9000",
    )

    # 8. AF-1058 — CLOSED
    po_id, line_id, ver = _issue(
        buyer=buyer,
        number="AF-1058",
        supplier=sup_deccan,
        material=mat_cib,
        ordered_kg="7500",
        due_date=due(-6),
        tolerance_pct="0.50",
    )
    rcpt_id, _, ver = _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-641",
        ticket="WB-641",
        lot="LOT-641A",
        declared_kg="7500",
        gross_kg="16500",
        tare_kg="9000",
    )
    _, ver = _inspect(
        qa=qa,
        receipt_id=rcpt_id,
        version=ver,
        evidence_ref="LAB-641",
        accepted_kg="7500",
    )
    _close(buyer=buyer, order_id=po_id, version=ver)

    # 9. AF-1059 — OPEN, partially accepted with open WEIGHT case
    _, line_id, ver = _issue(
        buyer=buyer,
        number="AF-1059",
        supplier=sup_bharat,
        material=mat_fesi,
        ordered_kg="9000",
        due_date=due(12),
        tolerance_pct="0.50",
    )
    rcpt_id, _, ver = _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-651",
        ticket="WB-651",
        lot="LOT-651A",
        declared_kg="4500",
        gross_kg="13400",
        tare_kg="9000",
    )
    _inspect(
        qa=qa,
        receipt_id=rcpt_id,
        version=ver,
        evidence_ref="LAB-651",
        accepted_kg="4400",
    )

    # 10. AF-1060 — OPEN, full rejection awaiting replacement load
    _, line_id, ver = _issue(
        buyer=buyer,
        number="AF-1060",
        supplier=sup_kalinga,
        material=mat_cpc,
        ordered_kg="3000",
        due_date=due(7),
        tolerance_pct="0.50",
    )
    rcpt_id, _, ver = _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-661",
        ticket="WB-661",
        lot="LOT-661A",
        declared_kg="1500",
        gross_kg="10500",
        tare_kg="9000",
    )
    _inspect(
        qa=qa,
        receipt_id=rcpt_id,
        version=ver,
        evidence_ref="LAB-661",
        accepted_kg="0",
        rejection_code="CONTAMINATION",
        note="Moisture and ash exceed spec limit.",
    )

    # 11. AF-1061 — OPEN, fulfilled and ready to close
    _, line_id, ver = _issue(
        buyer=buyer,
        number="AF-1061",
        supplier=sup_kalinga,
        material=mat_pifg,
        ordered_kg="5000",
        due_date=due(4),
        tolerance_pct="1.00",
    )
    rcpt_id, _, ver = _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-671",
        ticket="WB-671",
        lot="LOT-671A",
        declared_kg="5000",
        gross_kg="14000",
        tare_kg="9000",
    )
    _inspect(
        qa=qa,
        receipt_id=rcpt_id,
        version=ver,
        evidence_ref="LAB-671",
        accepted_kg="5000",
    )

    # 12. AF-1062 — CLOSED
    po_id, line_id, ver = _issue(
        buyer=buyer,
        number="AF-1062",
        supplier=sup_bharat,
        material=mat_femn,
        ordered_kg="6500",
        due_date=due(-11),
        tolerance_pct="0.75",
    )
    rcpt_id, _, ver = _receive(
        stores=stores,
        line_id=line_id,
        version=ver,
        challan="CH-681",
        ticket="WB-681",
        lot="LOT-681A",
        declared_kg="6500",
        gross_kg="15500",
        tare_kg="9000",
    )
    _, ver = _inspect(
        qa=qa,
        receipt_id=rcpt_id,
        version=ver,
        evidence_ref="LAB-681",
        accepted_kg="6500",
    )
    _close(buyer=buyer, order_id=po_id, version=ver)
