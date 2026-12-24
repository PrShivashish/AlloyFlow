"""Isolated interactive demo workspace provisioning, persona switching, reset, and cleanup."""

import hashlib
import hmac
import secrets
import uuid
from datetime import timedelta
from typing import Any

from django.conf import settings
from django.contrib.auth import get_user_model, login, logout
from django.db import connection, transaction
from django.middleware.csrf import rotate_token
from django.utils import timezone
from rest_framework import status

from apps.core.domain import reject_unknown_fields
from apps.core.errors import DomainError
from apps.identity.auth import (
    DEMO_WORKSPACE_SESSION_KEY,
    ensure_demo_workspace_active,
    get_active_membership,
    get_unauthenticated_session_payload,
    serialize_session_user,
    stamp_session_version,
)
from apps.identity.models import DemoWorkspace, Membership, Organization, Plant, Role, UserAccount
from apps.identity.throttling import consume_action_rate_limit

from .seed_data import seed_demo_workspace

# Fixed int64 advisory lock key serializing global active demo workspace cap checks.
DEMO_ADVISORY_LOCK_KEY = 71042026002

VALID_PERSONAS = frozenset({Role.BUYER, Role.STORES, Role.QA})
SWITCH_PERSONA_FIELDS = frozenset({"persona"})


def _remote_addr(request: Any) -> str:
    visitor = getattr(request, "demo_visitor", None)
    return visitor or str(request.META.get("REMOTE_ADDR", "") or "unknown")


def _visitor_hash(remote_addr: str) -> str:
    key = settings.SECRET_KEY.encode("utf-8")
    return hmac.new(key, remote_addr.strip().encode("utf-8"), hashlib.sha256).hexdigest()


def require_demo_enabled() -> None:
    """Gate all interactive demo operations behind ALLOYFLOW_DEMO_ENABLED."""
    if not getattr(settings, "ALLOYFLOW_DEMO_ENABLED", False):
        raise DomainError(
            code="DEMO_DISABLED",
            message="The interactive demo is disabled on this deployment.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


def _acquire_demo_capacity_lock() -> None:
    if connection.vendor == "postgresql":
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_xact_lock(%s)", [DEMO_ADVISORY_LOCK_KEY])


def _make_demo_member(
    *,
    plant: Plant,
    short_id: str,
    role: str,
    display_name: str,
) -> Membership:
    user_model = get_user_model()
    user = user_model(
        username=f"demo.{short_id.lower()}.{role.lower()}",
        email="",
        first_name=display_name,
        is_active=True,
        is_staff=False,
        is_superuser=False,
    )
    user.set_unusable_password()
    user.save(force_insert=True)
    UserAccount.objects.create(
        user=user,
        email=None,
        email_verified=False,
        is_org_admin=False,
        session_version=1,
    )
    return Membership.objects.create(
        user=user,
        plant=plant,
        role=role,
        display_name=display_name,
        is_active=True,
    )


def _deactivate_workspace(ws: DemoWorkspace) -> None:
    """Deactivate a demo workspace and its three users while preserving immutable AuditEvents."""
    user_model = get_user_model()
    membership_ids = [ws.buyer_membership_id, ws.stores_membership_id, ws.qa_membership_id]
    user_ids = list(
        Membership.objects.filter(pk__in=membership_ids).values_list("user_id", flat=True)
    )
    DemoWorkspace.objects.filter(pk=ws.pk).update(is_active=False)
    Membership.objects.filter(pk__in=membership_ids).update(is_active=False)
    if user_ids:
        user_model.objects.filter(pk__in=user_ids).update(is_active=False)


def _touch_workspace(ws: DemoWorkspace, *, force: bool = False) -> DemoWorkspace:
    """Renew idle timeout cleanly without writing on every read request."""
    now = timezone.now()
    idle_mins = int(getattr(settings, "ALLOYFLOW_DEMO_IDLE_MINUTES", 45))
    # Throttle DB writes to at most once every 5 minutes unless forced (e.g. persona switch)
    if not force and ws.last_active_at and (now - ws.last_active_at) < timedelta(minutes=5):
        return ws
    new_idle = min(ws.expires_at, now + timedelta(minutes=idle_mins))
    ws.last_active_at = now
    ws.idle_expires_at = new_idle
    ws.save(update_fields=["last_active_at", "idle_expires_at"])
    return ws


def _provision_workspace(*, visitor_hash: str, reset_count: int = 0) -> DemoWorkspace:
    """Atomically reserve capacity, create isolated org/plant/3 users, and seed 12 POs."""
    max_active = int(getattr(settings, "ALLOYFLOW_DEMO_MAX_ACTIVE", 50))
    idle_mins = int(getattr(settings, "ALLOYFLOW_DEMO_IDLE_MINUTES", 45))
    abs_mins = int(getattr(settings, "ALLOYFLOW_DEMO_ABSOLUTE_MINUTES", 180))
    now = timezone.now()

    with transaction.atomic():
        _acquire_demo_capacity_lock()
        active_count = DemoWorkspace.objects.filter(
            is_active=True,
            expires_at__gt=now,
            idle_expires_at__gt=now,
        ).count()
        if active_count >= max_active:
            raise DomainError(
                code="DEMO_CAPACITY_REACHED",
                message="All interactive demo slots are currently in use. Please try again soon.",
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                retry_after=60,
            )

        short_id = secrets.token_hex(4).upper()
        org = Organization.objects.create(
            name=f"Demo Foundry {short_id}",
            is_demo=True,
        )
        plant = Plant.objects.create(
            organization=org,
            code=f"DEMO-{short_id}",
            name="Demo Foundry Plant",
            timezone="Asia/Kolkata",
        )
        buyer = _make_demo_member(
            plant=plant,
            short_id=short_id,
            role=Role.BUYER,
            display_name="Priya Nair (Buyer)",
        )
        stores = _make_demo_member(
            plant=plant,
            short_id=short_id,
            role=Role.STORES,
            display_name="Rohan Verma (Stores)",
        )
        qa = _make_demo_member(
            plant=plant,
            short_id=short_id,
            role=Role.QA,
            display_name="Meera Iyer (QA)",
        )
        expires_at = now + timedelta(minutes=abs_mins)
        idle_expires_at = min(expires_at, now + timedelta(minutes=idle_mins))
        ws = DemoWorkspace.objects.create(
            organization=org,
            plant=plant,
            buyer_membership=buyer,
            stores_membership=stores,
            qa_membership=qa,
            visitor_hash=visitor_hash,
            last_active_at=now,
            expires_at=expires_at,
            idle_expires_at=idle_expires_at,
            is_active=True,
            reset_count=reset_count,
        )
        seed_demo_workspace(plant=plant, buyer=buyer, stores=stores, qa=qa)
        return ws


def _bind_demo_session(request: Any, ws: DemoWorkspace, membership: Membership) -> None:
    raw_request = getattr(request, "_request", request)
    login(raw_request, membership.user)
    raw_request.session[DEMO_WORKSPACE_SESSION_KEY] = str(ws.id)
    stamp_session_version(raw_request, membership.user)
    rotate_token(raw_request)


def _get_session_demo_workspace_id(request: Any) -> uuid.UUID | None:
    raw_request = getattr(request, "_request", request)
    raw = raw_request.session.get(DEMO_WORKSPACE_SESSION_KEY)
    if not isinstance(raw, str) or not raw:
        return None
    try:
        return uuid.UUID(raw)
    except ValueError:
        return None


def start_demo(request: Any) -> tuple[dict[str, Any], int]:
    """Start or resume an isolated interactive demo workspace for this browser session."""
    require_demo_enabled()
    remote_addr = _remote_addr(request)
    visitor_hash = _visitor_hash(remote_addr)

    # Never silently replace a real authenticated employee session with a demo session.
    user = request.user
    if user is not None and getattr(user, "is_authenticated", False) and user.is_active:
        existing_membership = (
            Membership.objects.select_related("plant", "plant__organization", "user")
            .filter(user=user, is_active=True)
            .first()
        )
        if existing_membership is None or not existing_membership.plant.organization.is_demo:
            raise DomainError(
                code="DEMO_SESSION_CONFLICT",
                message="Sign out of your workspace account before launching an interactive demo.",
                status_code=status.HTTP_409_CONFLICT,
            )
        session_ws_id = _get_session_demo_workspace_id(request)
        if (
            existing_membership is not None
            and existing_membership.plant.organization.is_demo
            and session_ws_id is not None
        ):
            ws = (
                DemoWorkspace.objects.filter(
                    pk=session_ws_id,
                    organization_id=existing_membership.plant.organization_id,
                )
                .select_related("organization", "plant")
                .first()
            )
            now = timezone.now()
            if ws is not None and ws.is_active and ws.expires_at > now and ws.idle_expires_at > now:
                ws = _touch_workspace(ws)
                return serialize_session_user(existing_membership, demo_workspace=ws), (
                    status.HTTP_200_OK
                )

    consume_action_rate_limit(
        namespace="demo_start",
        identifier=visitor_hash,
        remote_addr=remote_addr,
        limit=10,
        window_secs=600,
        message="Too many demo workspaces started. Wait before trying again.",
    )

    ws = _provision_workspace(visitor_hash=visitor_hash, reset_count=0)
    buyer = Membership.objects.select_related("plant", "plant__organization", "user").get(
        pk=ws.buyer_membership_id
    )
    _bind_demo_session(request, ws, buyer)
    return serialize_session_user(buyer, demo_workspace=ws), status.HTTP_201_CREATED


def switch_persona(request: Any, raw_data: Any) -> dict[str, Any]:
    """Switch between BUYER, STORES, and QA inside the caller's own active DemoWorkspace."""
    require_demo_enabled()
    data = reject_unknown_fields(raw_data, SWITCH_PERSONA_FIELDS)
    persona_raw = data.get("persona")
    if not isinstance(persona_raw, str) or persona_raw.strip().upper() not in VALID_PERSONAS:
        raise DomainError(
            code="INVALID_FIELD",
            message="persona must be BUYER, STORES, or QA.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"persona": ["Choose BUYER, STORES, or QA."]},
        )
    persona = persona_raw.strip().upper()

    membership = get_active_membership(request.user)
    if not membership.plant.organization.is_demo:
        raise DomainError(
            code="DEMO_ONLY",
            message="Persona switching is available only inside an interactive demo workspace.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    session_ws_id = _get_session_demo_workspace_id(request)
    if session_ws_id is None:
        raise DomainError(
            code="DEMO_EXPIRED",
            message="No active demo workspace is bound to this session.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    with transaction.atomic():
        ws = (
            DemoWorkspace.objects.select_for_update(of=("self",))
            .filter(
                pk=session_ws_id,
                organization_id=membership.plant.organization_id,
                plant_id=membership.plant_id,
            )
            .select_related("organization", "plant")
            .first()
        )
        ws = ensure_demo_workspace_active(ws)

        persona_map = {
            Role.BUYER: ws.buyer_membership_id,
            Role.STORES: ws.stores_membership_id,
            Role.QA: ws.qa_membership_id,
        }
        target_id = persona_map[persona]
        target = (
            Membership.objects.select_related("plant", "plant__organization", "user")
            .filter(
                pk=target_id,
                plant_id=ws.plant_id,
                plant__organization_id=ws.organization_id,
                plant__organization__is_demo=True,
                is_active=True,
                user__is_active=True,
            )
            .first()
        )
        if (
            target is None
            or target.user.is_staff
            or target.user.is_superuser
            or target.user.has_usable_password()
        ):
            raise DomainError(
                code="ROLE_DENIED",
                message="Cannot switch to the requested demo persona.",
                status_code=status.HTTP_403_FORBIDDEN,
            )

        ws = _touch_workspace(ws, force=True)
        _bind_demo_session(request, ws, target)
        return serialize_session_user(target, demo_workspace=ws)


def _provision_workspace_in_tx(*, visitor_hash: str, reset_count: int = 0) -> DemoWorkspace:
    """Provision a replacement workspace inside an existing atomic/locked transaction."""
    max_active = int(getattr(settings, "ALLOYFLOW_DEMO_MAX_ACTIVE", 50))
    idle_mins = int(getattr(settings, "ALLOYFLOW_DEMO_IDLE_MINUTES", 45))
    abs_mins = int(getattr(settings, "ALLOYFLOW_DEMO_ABSOLUTE_MINUTES", 180))
    now = timezone.now()

    active_count = DemoWorkspace.objects.filter(
        is_active=True,
        expires_at__gt=now,
        idle_expires_at__gt=now,
    ).count()
    if active_count >= max_active:
        raise DomainError(
            code="DEMO_CAPACITY_REACHED",
            message="All interactive demo slots are currently in use. Please try again soon.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            retry_after=60,
        )

    short_id = secrets.token_hex(4).upper()
    org = Organization.objects.create(
        name=f"Demo Foundry {short_id}",
        is_demo=True,
    )
    plant = Plant.objects.create(
        organization=org,
        code=f"DEMO-{short_id}",
        name="Demo Foundry Plant",
        timezone="Asia/Kolkata",
    )
    buyer = _make_demo_member(
        plant=plant,
        short_id=short_id,
        role=Role.BUYER,
        display_name="Priya Nair (Buyer)",
    )
    stores = _make_demo_member(
        plant=plant,
        short_id=short_id,
        role=Role.STORES,
        display_name="Rohan Verma (Stores)",
    )
    qa = _make_demo_member(
        plant=plant,
        short_id=short_id,
        role=Role.QA,
        display_name="Meera Iyer (QA)",
    )
    expires_at = now + timedelta(minutes=abs_mins)
    idle_expires_at = min(expires_at, now + timedelta(minutes=idle_mins))
    ws = DemoWorkspace.objects.create(
        organization=org,
        plant=plant,
        buyer_membership=buyer,
        stores_membership=stores,
        qa_membership=qa,
        visitor_hash=visitor_hash,
        last_active_at=now,
        expires_at=expires_at,
        idle_expires_at=idle_expires_at,
        is_active=True,
        reset_count=reset_count,
    )
    seed_demo_workspace(plant=plant, buyer=buyer, stores=stores, qa=qa)
    return ws


def reset_demo(request: Any) -> dict[str, Any]:
    """Atomically replace the caller's demo workspace; preserve old workspace on any failure."""
    require_demo_enabled()
    membership = get_active_membership(request.user)
    if not membership.plant.organization.is_demo:
        raise DomainError(
            code="DEMO_ONLY",
            message="Reset is available only inside an interactive demo workspace.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    remote_addr = _remote_addr(request)
    visitor_hash = _visitor_hash(remote_addr)
    consume_action_rate_limit(
        namespace="demo_reset",
        identifier=visitor_hash,
        remote_addr=remote_addr,
        limit=10,
        window_secs=600,
        message="Too many demo resets. Wait before trying again.",
    )

    session_ws_id = _get_session_demo_workspace_id(request)
    if session_ws_id is None:
        raise DomainError(
            code="DEMO_EXPIRED",
            message="No active demo workspace is bound to this session.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )

    with transaction.atomic():
        # Consistent lock order: global advisory cap lock first, then old DemoWorkspace row lock.
        _acquire_demo_capacity_lock()
        old_ws = (
            DemoWorkspace.objects.select_for_update()
            .filter(
                pk=session_ws_id,
                organization_id=membership.plant.organization_id,
            )
            .first()
        )
        old_ws = ensure_demo_workspace_active(old_ws)
        next_reset_count = old_ws.reset_count + 1
        # Provision replacement while old workspace stays active until replacement succeeds.
        # Deactivate old workspace right before checking cap inside the same atomic transaction;
        # if provisioning fails, the entire transaction rolls back and old_ws remains active!
        _deactivate_workspace(old_ws)
        new_ws = _provision_workspace_in_tx(
            visitor_hash=visitor_hash, reset_count=next_reset_count
        )
        buyer = Membership.objects.select_related("plant", "plant__organization", "user").get(
            pk=new_ws.buyer_membership_id
        )

    _bind_demo_session(request, new_ws, buyer)
    return serialize_session_user(buyer, demo_workspace=new_ws)


def end_demo(request: Any) -> dict[str, Any]:
    """Deactivate the caller's demo workspace and clear the session cleanly."""
    raw_request = getattr(request, "_request", request)
    user = request.user
    if user is not None and getattr(user, "is_authenticated", False) and user.is_active:
        membership = (
            Membership.objects.select_related("plant", "plant__organization")
            .filter(user=user, is_active=True)
            .first()
        )
        if membership is not None and not membership.plant.organization.is_demo:
            raise DomainError(
                code="DEMO_ONLY",
                message="End demo is available only inside an interactive demo workspace.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        session_ws_id = _get_session_demo_workspace_id(request)
        if membership is not None and membership.plant.organization.is_demo:
            with transaction.atomic():
                qs = DemoWorkspace.objects.select_for_update().filter(
                    organization_id=membership.plant.organization_id
                )
                if session_ws_id is not None:
                    qs = qs.filter(pk=session_ws_id)
                ws = qs.first()
                if ws is not None and ws.is_active:
                    _deactivate_workspace(ws)

    logout(raw_request)
    return get_unauthenticated_session_payload()


def cleanup_expired_demo_workspaces(*, dry_run: bool = True) -> int:
    """Deactivate expired active DemoWorkspace rows while preserving AuditEvents."""
    now = timezone.now()
    expired_qs = DemoWorkspace.objects.filter(is_active=True).filter(
        expires_at__lte=now
    ) | DemoWorkspace.objects.filter(is_active=True).filter(idle_expires_at__lte=now)
    expired_ids = list(expired_qs.distinct().values_list("pk", flat=True))
    if dry_run or not expired_ids:
        return len(expired_ids)

    deactivated = 0
    for ws_id in expired_ids:
        with transaction.atomic():
            ws = DemoWorkspace.objects.select_for_update().filter(pk=ws_id, is_active=True).first()
            if ws is None:
                continue
            check_now = timezone.now()
            if ws.expires_at > check_now and ws.idle_expires_at > check_now:
                continue
            _deactivate_workspace(ws)
            deactivated += 1
    return deactivated
