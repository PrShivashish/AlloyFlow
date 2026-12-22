"""Shared synthetic test fixtures for AlloyFlow PostgreSQL acceptance tests."""

import secrets
import uuid
from dataclasses import dataclass

from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.catalog.models import Material, Supplier
from apps.identity.models import Membership, Organization, Plant, Role


@dataclass
class PlantBundle:
    """Complete isolated plant fixture with role accounts and catalog records."""

    org: Organization
    plant: Plant
    buyer1: Membership
    buyer2: Membership | None
    stores: Membership
    qa: Membership
    supplier_orion: Supplier
    material_msa: Material
    material_inactive: Material | None
    password: str


def _make_member(plant: Plant, username: str, display_name: str, role: str, password: str):
    user_model = get_user_model()
    user = user_model.objects.create_user(username=username, password=password)
    return Membership.objects.create(
        user=user,
        plant=plant,
        role=role,
        display_name=display_name,
        is_active=True,
    )


def create_two_plant_fixtures() -> tuple[PlantBundle, PlantBundle]:
    """Create Org A / Plant East and Org B / Plant West with overlapping codes."""
    pw = f"Test-{secrets.token_urlsafe(12)}"

    org_a = Organization.objects.create(name="Test Org A")
    east_plant = Plant.objects.create(
        organization=org_a, code="EAST", name="East Foundry", timezone="Asia/Kolkata"
    )
    east = PlantBundle(
        org=org_a,
        plant=east_plant,
        buyer1=_make_member(east_plant, "east.buyer1", "Priya Nair (Buyer)", Role.BUYER, pw),
        buyer2=_make_member(east_plant, "east.buyer2", "Vikram Joshi (Buyer)", Role.BUYER, pw),
        stores=_make_member(east_plant, "east.stores1", "Rohan Verma (Stores)", Role.STORES, pw),
        qa=_make_member(east_plant, "east.qa1", "Meera Iyer (QA)", Role.QA, pw),
        supplier_orion=Supplier.objects.create(
            plant=east_plant, code="ORION", name="Orion Recyclers", is_active=True
        ),
        material_msa=Material.objects.create(
            plant=east_plant,
            code="MS-A",
            name="Baled steel scrap",
            grade="MS-A",
            spec_ref="DEMO-01",
            spec_revision=3,
            is_active=True,
        ),
        material_inactive=Material.objects.create(
            plant=east_plant,
            code="OBS-X",
            name="Obsolete scrap",
            grade="OBS-X",
            spec_ref="DEMO-00",
            spec_revision=1,
            is_active=False,
        ),
        password=pw,
    )

    org_b = Organization.objects.create(name="Test Org B")
    west_plant = Plant.objects.create(
        organization=org_b, code="WEST", name="West Casting", timezone="Asia/Kolkata"
    )
    west = PlantBundle(
        org=org_b,
        plant=west_plant,
        buyer1=_make_member(west_plant, "west.buyer1", "Ananya Rao (Buyer)", Role.BUYER, pw),
        buyer2=None,
        stores=_make_member(west_plant, "west.stores1", "Karan Singh (Stores)", Role.STORES, pw),
        qa=_make_member(west_plant, "west.qa1", "Divya Menon (QA)", Role.QA, pw),
        supplier_orion=Supplier.objects.create(
            plant=west_plant, code="ORION", name="Orion Recyclers West", is_active=True
        ),
        material_msa=Material.objects.create(
            plant=west_plant,
            code="MS-A",
            name="Baled steel scrap",
            grade="MS-A",
            spec_ref="DEMO-01",
            spec_revision=3,
            is_active=True,
        ),
        material_inactive=None,
        password=pw,
    )
    return east, west


def make_csrf_client() -> APIClient:
    """Create a CSRF-enforcing APIClient with an initialized CSRF cookie."""
    client = APIClient(enforce_csrf_checks=True)
    resp = client.get("/api/v1/session/")
    assert resp.status_code == 200
    return client


def login_client(username: str, password: str) -> APIClient:
    """Return an authenticated, CSRF-enforcing APIClient."""
    client = make_csrf_client()
    csrf = client.cookies["csrftoken"].value
    resp = client.post(
        "/api/v1/session/login/",
        {"username": username, "password": password},
        format="json",
        HTTP_X_CSRFTOKEN=csrf,
    )
    assert resp.status_code == 200, f"Login failed for {username}: {resp.content}"
    return client


def auth_headers(
    client: APIClient,
    *,
    key: str | None = None,
    version: int | None = None,
) -> dict[str, str]:
    """Build CSRF, Idempotency-Key, and optional quoted If-Match headers."""
    headers: dict[str, str] = {}
    if "csrftoken" in client.cookies:
        headers["HTTP_X_CSRFTOKEN"] = client.cookies["csrftoken"].value
    if key is not None:
        headers["HTTP_IDEMPOTENCY_KEY"] = key
    if version is not None:
        headers["HTTP_IF_MATCH"] = f'"{version}"'
    return headers


def new_key(prefix: str = "k") -> str:
    """Generate a unique valid Idempotency-Key."""
    return f"{prefix}-{uuid.uuid4().hex}"
