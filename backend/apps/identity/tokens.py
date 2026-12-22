"""CSPRNG action token generation, SHA-256 hashing, and safe email dispatch helpers."""

import hashlib
import secrets
from datetime import timedelta
from urllib.parse import quote

from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from .models import ActionToken, ActionTokenKind, Membership, Plant


def hash_action_token(raw_token: str) -> str:
    """Compute SHA-256 hex digest of a raw single-use token."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_raw_token() -> str:
    """Generate a >=256-bit CSPRNG URL-safe token."""
    return secrets.token_urlsafe(32)


def build_public_action_url(path: str, raw_token: str) -> str:
    """Construct a safe absolute action URL using configured ALLOYFLOW_PUBLIC_BASE_URL."""
    base = str(getattr(settings, "ALLOYFLOW_PUBLIC_BASE_URL", "http://localhost:8080")).rstrip("/")
    clean_path = path if path.startswith("/") else f"/{path}"
    return f"{base}{clean_path}?token={quote(raw_token, safe='')}"


def issue_action_token(
    *,
    kind: str,
    email: str,
    expires_in: timedelta,
    user=None,
    plant: Plant | None = None,
    role: str = "",
    invited_by: Membership | None = None,
) -> tuple[ActionToken, str]:
    """Persist only the SHA-256 hash of a new single-use ActionToken; return (token, raw_token)."""
    raw_token = generate_raw_token()
    token = ActionToken.objects.create(
        kind=kind,
        token_hash=hash_action_token(raw_token),
        user=user,
        email=email.strip().lower(),
        plant=plant,
        role=role,
        invited_by=invited_by,
        expires_at=timezone.now() + expires_in,
    )
    return token, raw_token


def revoke_open_user_tokens(user, kind: str) -> None:
    """Revoke all unused, unrevoked tokens of a given kind for a user."""
    now = timezone.now()
    ActionToken.objects.filter(
        user=user,
        kind=kind,
        used_at__isnull=True,
        revoked_at__isnull=True,
    ).update(revoked_at=now)


def send_verification_email(*, email: str, raw_token: str) -> None:
    """Send an email verification message using the configured Django email backend."""
    url = build_public_action_url("/verify-email", raw_token)
    send_mail(
        subject="Verify your AlloyFlow email address",
        message=(
            "Welcome to AlloyFlow.\n\n"
            f"Verify your email address by opening this single-use link:\n{url}\n\n"
            "If you did not create an account, you can ignore this message."
        ),
        from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@alloyflow.local"),
        recipient_list=[email],
        fail_silently=False,
    )


def send_password_reset_email(*, email: str, raw_token: str) -> None:
    """Send a password reset message using the configured Django email backend."""
    url = build_public_action_url("/reset-password", raw_token)
    send_mail(
        subject="Reset your AlloyFlow password",
        message=(
            "A password reset was requested for your AlloyFlow account.\n\n"
            f"Choose a new password using this single-use link (expires in 60 minutes):\n{url}\n\n"
            "If you did not request this, you can safely ignore this message."
        ),
        from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@alloyflow.local"),
        recipient_list=[email],
        fail_silently=False,
    )


def send_invitation_email(
    *,
    email: str,
    raw_token: str,
    plant: Plant,
    role: str,
    expires_hours: int,
) -> None:
    """Send a workspace invitation message using the configured Django email backend."""
    url = build_public_action_url("/accept-invite", raw_token)
    send_mail(
        subject=f"You are invited to {plant.name} on AlloyFlow",
        message=(
            f"You have been invited to join {plant.name} ({plant.code}) "
            f"with the {role} role on AlloyFlow.\n\n"
            f"Accept your invitation using this single-use link "
            f"(expires in {expires_hours} hours):\n{url}\n\n"
            "If you were not expecting this invitation, you can ignore this message."
        ),
        from_email=getattr(settings, "DEFAULT_FROM_EMAIL", "noreply@alloyflow.local"),
        recipient_list=[email],
        fail_silently=False,
    )


def get_token_expiry(kind: str) -> timedelta:
    """Default TTL per ActionTokenKind."""
    if kind == ActionTokenKind.PASSWORD_RESET:
        return timedelta(minutes=60)
    if kind == ActionTokenKind.INVITE:
        return timedelta(hours=72)
    return timedelta(hours=24)
