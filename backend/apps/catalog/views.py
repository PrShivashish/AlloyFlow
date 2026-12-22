"""Plant-scoped catalog read and admin provisioning endpoints."""

from django.db import IntegrityError, transaction
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.domain import normalize_ref, reject_unknown_fields, validate_plain_note
from apps.core.errors import DomainError
from apps.identity.auth import get_active_membership, get_user_account

from .models import Material, Supplier


def _require_catalog_admin(membership) -> None:
    if membership.role != "BUYER":
        raise DomainError(
            code="ROLE_DENIED",
            message="Only workspace administrators with Buyer role can manage the plant catalog.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    account = get_user_account(membership.user)
    is_demo = bool(membership.plant.organization.is_demo)
    if not is_demo and (account is None or not account.is_org_admin):
        raise DomainError(
            code="ROLE_DENIED",
            message="Only organization administrators can manage the plant catalog.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


class CatalogView(APIView):
    """Return active suppliers and materials scoped to the signed-in user's plant."""

    def get(self, request: Request) -> Response:
        membership = get_active_membership(request.user)
        suppliers = Supplier.objects.filter(plant=membership.plant, is_active=True).order_by("code")
        materials = Material.objects.filter(plant=membership.plant, is_active=True).order_by("code")
        return Response(
            {
                "suppliers": [
                    {
                        "id": str(s.id),
                        "code": s.code,
                        "name": s.name,
                    }
                    for s in suppliers
                ],
                "materials": [
                    {
                        "id": str(m.id),
                        "code": m.code,
                        "name": m.name,
                        "grade": m.grade,
                        "spec_ref": m.spec_ref,
                        "spec_revision": m.spec_revision,
                    }
                    for m in materials
                ],
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_protect, name="dispatch")
class SupplierCreateView(APIView):
    """Create a plant-scoped approved supplier (org admin / demo buyer only)."""

    def post(self, request: Request) -> Response:
        membership = get_active_membership(request.user)
        _require_catalog_admin(membership)
        data = reject_unknown_fields(request.data, {"code", "name"})
        code = normalize_ref(data.get("code"), field_name="code")
        name = validate_plain_note(
            data.get("name"),
            field_name="name",
            required=True,
            max_length=128,
        )
        if len(name) < 2:
            raise DomainError(
                code="INVALID_FIELD",
                message="Supplier name must be at least 2 characters.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={"name": ["Enter at least 2 characters."]},
            )
        try:
            with transaction.atomic():
                supplier = Supplier.objects.create(
                    plant=membership.plant,
                    code=code,
                    name=name,
                    is_active=True,
                )
        except IntegrityError as err:
            raise DomainError(
                code="DUPLICATE_SUPPLIER",
                message="A supplier with this code already exists in your plant.",
                status_code=status.HTTP_409_CONFLICT,
                field_errors={"code": ["Choose a unique supplier code."]},
            ) from err
        return Response(
            {"id": str(supplier.id), "code": supplier.code, "name": supplier.name},
            status=status.HTTP_201_CREATED,
        )


@method_decorator(csrf_protect, name="dispatch")
class MaterialCreateView(APIView):
    """Create a plant-scoped material grade and spec revision (org admin / demo buyer only)."""

    def post(self, request: Request) -> Response:
        membership = get_active_membership(request.user)
        _require_catalog_admin(membership)
        data = reject_unknown_fields(
            request.data, {"code", "name", "grade", "spec_ref", "spec_revision"}
        )
        code = normalize_ref(data.get("code"), field_name="code")
        name = validate_plain_note(
            data.get("name"),
            field_name="name",
            required=True,
            max_length=128,
        )
        grade = normalize_ref(data.get("grade"), field_name="grade")
        spec_ref = normalize_ref(data.get("spec_ref"), field_name="spec_ref")
        spec_rev_raw = data.get("spec_revision", 1)
        if isinstance(spec_rev_raw, bool) or not isinstance(spec_rev_raw, int) or spec_rev_raw < 1:
            raise DomainError(
                code="INVALID_FIELD",
                message="spec_revision must be a positive integer.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={"spec_revision": ["Enter an integer >= 1."]},
            )
        if len(name) < 2:
            raise DomainError(
                code="INVALID_FIELD",
                message="Material name must be at least 2 characters.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={"name": ["Enter at least 2 characters."]},
            )
        try:
            with transaction.atomic():
                material = Material.objects.create(
                    plant=membership.plant,
                    code=code,
                    name=name,
                    grade=grade,
                    spec_ref=spec_ref,
                    spec_revision=spec_rev_raw,
                    is_active=True,
                )
        except IntegrityError as err:
            raise DomainError(
                code="DUPLICATE_MATERIAL",
                message="A material with this code already exists in your plant.",
                status_code=status.HTTP_409_CONFLICT,
                field_errors={"code": ["Choose a unique material code."]},
            ) from err
        return Response(
            {
                "id": str(material.id),
                "code": material.code,
                "name": material.name,
                "grade": material.grade,
                "spec_ref": material.spec_ref,
                "spec_revision": material.spec_revision,
            },
            status=status.HTTP_201_CREATED,
        )
