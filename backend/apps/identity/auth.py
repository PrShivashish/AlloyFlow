"""Active membership resolution, session version checks, and demo expiry guards."""

from collections.abc import Iterable
from datetime import UTC
from typing import Any

from django.conf import settings
from django.db import connection
from django.middleware.csrf import get_token
from django.utils import timezone
from rest_framework import status

from apps.core.errors import DomainError

from .models import DemoWorkspace, Membership, UserAccount

SESSION_VERSION_KEY = "session_version"
DEMO_WORKSPACE_SESSION_KEY = "demo_workspace_id"


def _unwrap_request(request: Any) -> Any:
    return getattr(request, "_request", request)


def get_feature_flags() -> dict[str, bool]:
    """Return public feature flags safe to expose in session responses."""
    return {
        "demo_enabled": bool(getattr(settings, "ALLOYFLOW_DEMO_ENABLED", False)),
        "registration_enabled": bool(getattr(settings, "ALLOYFLOW_REGISTRATION_ENABLED", False)),
    }


def get_unauthenticated_session_payload() -> dict[str, Any]:
    """Return normalized unauthenticated session response."""
    return {
        "authenticated": False,
        "is_demo": False,
        "features": get_feature_flags(),
        "demo": None,
        "user": None,
    }


def get_user_account(user: Any) -> UserAccount | None:
    """Safely retrieve UserAccount for a user without raising RelatedObjectDoesNotExist."""
    if user is None or not getattr(user, "pk", None):
        return None
    return UserAccount.objects.filter(user_id=user.pk).first()


def is_demo_user(user: Any) -> bool:
    """Return True if user holds a membership inside a demo organization."""
    if user is None or not getattr(user, "pk", None):
        return False
    return Membership.objects.filter(user_id=user.pk, plant__organization__is_demo=True).exists()


def stamp_session_version(request: Any, user: Any) -> int:
    """Store the user's current UserAccount.session_version in the session."""
    account = (
        UserAccount.objects.filter(user_id=user.pk).only("session_version").first()
        if user is not None and getattr(user, "pk", None)
        else None
    )
    version = account.session_version if account is not None else 1
    raw_request = _unwrap_request(request)
    raw_request.session[SESSION_VERSION_KEY] = version
    return version


def verify_session_version(request: Any, user: Any) -> bool:
    """Verify the session's stamped session_version matches UserAccount.session_version."""
    if user is None or not getattr(user, "pk", None):
        return False
    account = UserAccount.objects.filter(user_id=user.pk).only("session_version").first()
    if account is None:
        return True
    raw_request = _unwrap_request(request)
    sess_ver = raw_request.session.get(SESSION_VERSION_KEY)
    if sess_ver is None:
        return account.session_version == 1
    return (
        isinstance(sess_ver, int)
        and not isinstance(sess_ver, bool)
        and sess_ver == account.session_version
    )


def get_demo_workspace_for_membership(membership: Membership) -> DemoWorkspace | None:
    """Fetch the DemoWorkspace bound to a demo membership's organization, or None."""
    if not membership.plant.organization.is_demo:
        return None
    return DemoWorkspace.objects.filter(organization_id=membership.plant.organization_id).first()


def ensure_demo_workspace_active(ws: DemoWorkspace | None) -> DemoWorkspace:
    """Raise 401 DEMO_EXPIRED when a demo workspace is missing, inactive, or past expiry."""
    now = timezone.now()
    if ws is None or not ws.is_active or ws.expires_at <= now or ws.idle_expires_at <= now:
        raise DomainError(
            code="DEMO_EXPIRED",
            message="This demo session has expired. Start a fresh demo workspace to continue.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    return ws


def get_active_membership(user: Any) -> Membership:
    """Resolve active Membership with plant, org, and demo expiry check, or raise 401."""
    if (
        user is None
        or not getattr(user, "is_authenticated", False)
        or not getattr(user, "is_active", False)
    ):
        raise DomainError(
            code="AUTH_REQUIRED",
            message="Authentication required. Sign in to continue.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    membership = (
        Membership.objects.select_related("plant", "plant__organization", "user")
        .filter(user=user, is_active=True)
        .first()
    )
    if membership is None:
        raise DomainError(
            code="AUTH_REQUIRED",
            message="Your account is inactive or has no active plant assignment.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    if membership.plant.organization.is_demo:
        ws = get_demo_workspace_for_membership(membership)
        ws = ensure_demo_workspace_active(ws)
        # Renew idle window on legitimate workspace activity, throttled to once per 5 min.
        now = timezone.now()
        if (now - ws.last_active_at).total_seconds() >= 300:
            idle_mins = int(getattr(settings, "ALLOYFLOW_DEMO_IDLE_MINUTES", 45))
            from datetime import timedelta

            ws.last_active_at = now
            ws.idle_expires_at = min(ws.expires_at, now + timedelta(minutes=idle_mins))
            DemoWorkspace.objects.filter(pk=ws.pk, is_active=True).update(
                last_active_at=ws.last_active_at,
                idle_expires_at=ws.idle_expires_at,
            )
    return membership


def recheck_active_membership(membership: Membership) -> Membership:
    """Keep the original actor and plant assignment stable through commit or replay.

    Uses PostgreSQL `FOR SHARE OF m, u` so:
    - Concurrent role/plant/active changes or deletes block until commit.
    - Same-user concurrent requests do not serialize unnecessarily.
    - PostgreSQL requires UPDATE on >=1 column for FOR SHARE; `af_runtime` holds
      UPDATE(created_at) only, keeping role, plant_id, is_active, display_name,
      and user_id strictly denied (SQLSTATE 42501).
    """
    if connection.vendor == "postgresql":
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT m.id
                FROM identity_membership m
                INNER JOIN auth_user u ON u.id = m.user_id
                WHERE m.id = %s
                  AND m.plant_id = %s
                  AND m.user_id = %s
                  AND m.is_active = TRUE
                  AND u.is_active = TRUE
                FOR SHARE OF m, u
                """,
                [str(membership.pk), str(membership.plant_id), membership.user_id],
            )
            locked = cursor.fetchone()
        if locked is None:
            raise DomainError(
                code="AUTH_REQUIRED",
                message="Your account is inactive or has no active plant assignment.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        fresh = (
            Membership.objects.select_related("plant", "plant__organization", "user")
            .filter(
                pk=membership.pk,
                plant_id=membership.plant_id,
                user_id=membership.user_id,
                is_active=True,
                user__is_active=True,
            )
            .first()
        )
    else:
        fresh = (
            Membership.objects.select_related("plant", "plant__organization", "user")
            .select_for_update(of=("self", "user"), no_key=True)
            .filter(
                pk=membership.pk,
                plant_id=membership.plant_id,
                user_id=membership.user_id,
                is_active=True,
                user__is_active=True,
            )
            .first()
        )
    if fresh is None:
        raise DomainError(
            code="AUTH_REQUIRED",
            message="Your account is inactive or has no active plant assignment.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )
    if fresh.plant.organization.is_demo:
        ws = get_demo_workspace_for_membership(fresh)
        ensure_demo_workspace_active(ws)
    return fresh


def require_role(membership: Membership, allowed_roles: Iterable[str]) -> None:
    """Ensure the membership holds one of the allowed roles, else raise 403 ROLE_DENIED."""
    if membership.role not in set(allowed_roles):
        raise DomainError(
            code="ROLE_DENIED",
            message="You do not have permission to perform this action.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


def _fmt_iso_utc(dt: Any) -> str:
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def serialize_demo_info(demo_workspace: DemoWorkspace) -> dict[str, Any]:
    """Serialize safe interactive demo workspace metadata."""
    return {
        "workspace_id": str(demo_workspace.id),
        "expires_at": _fmt_iso_utc(demo_workspace.expires_at),
        "idle_expires_at": _fmt_iso_utc(demo_workspace.idle_expires_at),
        "reset_count": demo_workspace.reset_count,
    }


def serialize_session_user(
    membership: Membership,
    demo_workspace: DemoWorkspace | None = None,
) -> dict[str, Any]:
    """Serialize safe authenticated user & plant session payload (backward compatible)."""
    account = get_user_account(membership.user)
    is_demo = bool(membership.plant.organization.is_demo)
    ws = demo_workspace
    if is_demo and ws is None:
        ws = get_demo_workspace_for_membership(membership)
    return {
        "authenticated": True,
        "is_demo": is_demo,
        "features": get_feature_flags(),
        "demo": serialize_demo_info(ws) if (is_demo and ws is not None) else None,
        "user": {
            "id": str(membership.id),
            "username": membership.user.get_username(),
            "display_name": membership.display_name,
            "role": membership.role,
            "email": account.email if account is not None else None,
            "email_verified": bool(account.email_verified) if account is not None else False,
            "is_org_admin": bool(account.is_org_admin) if account is not None else False,
            "plant": {
                "id": str(membership.plant.id),
                "code": membership.plant.code,
                "name": membership.plant.name,
                "organization_name": membership.plant.organization.name,
                "timezone": membership.plant.timezone,
            },
        },
    }


def serialize_account_only_session(user: Any, account: UserAccount) -> dict[str, Any]:
    """Serialize session for a newly registered user awaiting workspace creation or invite."""
    display_name = (user.get_full_name() or user.first_name or user.get_username()).strip()
    return {
        "authenticated": True,
        "is_demo": False,
        "features": get_feature_flags(),
        "demo": None,
        "user": {
            "id": str(account.id),
            "username": user.get_username(),
            "display_name": display_name,
            "role": None,
            "email": account.email,
            "email_verified": bool(account.email_verified),
            "is_org_admin": bool(account.is_org_admin),
            "plant": None,
        },
    }


def attach_csrf_metadata(payload: dict[str, Any], request: Any) -> dict[str, Any]:
    """Attach Django-issued masked CSRF token and exact cookie name to a session payload.

    Eliminates ambiguous client-side cookie-name guessing across deployments sharing a host.
    """
    django_req = getattr(request, "_request", request)
    result = dict(payload)
    result["csrf_token"] = get_token(django_req)
    result["csrf_cookie_name"] = settings.CSRF_COOKIE_NAME
    return result


def serialize_account_payload(
    *,
    user: Any,
    account: UserAccount | None,
    membership: Membership | None,
    demo_workspace: DemoWorkspace | None = None,
) -> dict[str, Any]:
    """Serialize safe response for GET /api/v1/account/."""
    is_demo = bool(membership is not None and membership.plant.organization.is_demo)
    ws = demo_workspace
    if is_demo and ws is None and membership is not None:
        ws = get_demo_workspace_for_membership(membership)
    display_name = (
        membership.display_name
        if membership is not None
        else (user.get_full_name() or user.first_name or user.get_username()).strip()
    )
    resolved_id = (
        membership.id if membership is not None else (account.id if account else user.pk)
    )
    return {
        "id": str(resolved_id),
        "username": user.get_username(),
        "display_name": display_name,
        "email": account.email if account is not None else None,
        "email_verified": bool(account.email_verified) if account is not None else False,
        "is_org_admin": bool(account.is_org_admin) if account is not None else False,
        "is_demo": is_demo,
        "has_membership": membership is not None,
        "role": membership.role if membership is not None else None,
        "plant": (
            {
                "id": str(membership.plant.id),
                "code": membership.plant.code,
                "name": membership.plant.name,
                "organization_name": membership.plant.organization.name,
                "timezone": membership.plant.timezone,
            }
            if membership is not None
            else None
        ),
        "features": get_feature_flags(),
        "demo": serialize_demo_info(ws) if (is_demo and ws is not None) else None,
    }
