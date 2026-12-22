"""Phase 2 identity onboarding, password recovery, workspace creation, and invite services."""

import secrets
from datetime import timedelta
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.contrib.auth import get_user_model, password_validation
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone
from rest_framework import status

from apps.core.domain import normalize_ref, reject_unknown_fields, validate_plain_note
from apps.core.errors import DomainError

from .auth import get_user_account, is_demo_user
from .models import (
    ActionToken,
    ActionTokenKind,
    Membership,
    Organization,
    Plant,
    Role,
    UserAccount,
)
from .throttling import consume_action_rate_limit
from .tokens import (
    get_token_expiry,
    hash_action_token,
    issue_action_token,
    revoke_open_user_tokens,
    send_invitation_email,
    send_password_reset_email,
    send_verification_email,
)

REGISTER_FIELDS = frozenset({"full_name", "email", "password", "password_confirm"})
TOKEN_ONLY_FIELDS = frozenset({"token"})
EMAIL_ONLY_FIELDS = frozenset({"email"})
RESET_PASSWORD_FIELDS = frozenset({"token", "new_password", "password_confirm"})
CHANGE_PASSWORD_FIELDS = frozenset({"current_password", "new_password", "password_confirm"})
CREATE_WORKSPACE_FIELDS = frozenset({"organization_name", "plant_code", "plant_name", "timezone"})
CREATE_INVITE_FIELDS = frozenset({"email", "role", "expires_hours"})
ACCEPT_INVITE_FIELDS = frozenset({"token", "full_name", "password", "password_confirm"})

VALID_ROLES = frozenset({Role.BUYER, Role.STORES, Role.QA})

GENERIC_REGISTER_MESSAGE = "If this email is eligible, a verification link has been sent."
GENERIC_RESEND_MESSAGE = (
    "If an unverified account matches that email, a verification link has been sent."
)
GENERIC_FORGOT_MESSAGE = "If an account matches that email, a password reset link has been sent."


def require_registration_enabled() -> None:
    """Gate self-registration and self-serve workspace creation behind feature flag."""
    if not getattr(settings, "ALLOYFLOW_REGISTRATION_ENABLED", False):
        raise DomainError(
            code="REGISTRATION_DISABLED",
            message="Self-service registration is disabled on this deployment.",
            status_code=status.HTTP_403_FORBIDDEN,
        )


def _normalize_email(raw_value: Any, field_name: str = "email") -> str:
    if not isinstance(raw_value, str):
        raise DomainError(
            code="INVALID_FIELD",
            message="Enter a valid email address.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter a valid email address."]},
        )
    email = raw_value.strip().lower()
    if not email or len(email) > 254:
        raise DomainError(
            code="INVALID_FIELD",
            message="Enter a valid email address.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter a valid email address (up to 254 characters)."]},
        )
    try:
        validate_email(email)
    except DjangoValidationError as err:
        raise DomainError(
            code="INVALID_FIELD",
            message="Enter a valid email address.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter a valid email address."]},
        ) from err
    return email


def _validate_full_name(raw_value: Any, field_name: str = "full_name") -> str:
    cleaned = validate_plain_note(raw_value, field_name=field_name, required=True, max_length=128)
    if len(cleaned) < 2:
        raise DomainError(
            code="INVALID_FIELD",
            message="Enter your full name (at least 2 characters).",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter at least 2 characters."]},
        )
    return cleaned


def _validate_new_password_pair(
    new_password_raw: Any,
    confirm_raw: Any,
    *,
    field_key: str = "password",
    user: Any = None,
) -> str:
    if not isinstance(new_password_raw, str) or not isinstance(confirm_raw, str):
        raise DomainError(
            code="INVALID_FIELD",
            message="Password fields must be strings.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if not new_password_raw or len(new_password_raw) > 256:
        raise DomainError(
            code="INVALID_FIELD",
            message="Password must be between 1 and 256 characters.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_key: ["Enter a valid password."]},
        )
    if new_password_raw != confirm_raw:
        raise DomainError(
            code="INVALID_FIELD",
            message="Passwords do not match.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"password_confirm": ["Passwords must match."]},
        )
    try:
        password_validation.validate_password(new_password_raw, user=user)
    except DjangoValidationError as err:
        raise DomainError(
            code="INVALID_FIELD",
            message="Choose a stronger password.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_key: list(err.messages)},
        ) from err
    return new_password_raw


def _validate_raw_token(raw_value: Any) -> str:
    if not isinstance(raw_value, str):
        raise DomainError(
            code="INVALID_TOKEN",
            message="This link is invalid or has expired.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    token = raw_value.strip()
    if not token or len(token) > 256:
        raise DomainError(
            code="INVALID_TOKEN",
            message="This link is invalid or has expired.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    return token


def _invalid_token_error() -> DomainError:
    return DomainError(
        code="INVALID_TOKEN",
        message="This link is invalid, already used, or has expired.",
        status_code=status.HTTP_400_BAD_REQUEST,
    )


def _generate_username() -> str:
    return f"u_{secrets.token_hex(8)}"


def _resolve_timezone(raw_value: Any) -> str:
    if raw_value is None or raw_value == "":
        return "Asia/Kolkata"
    if not isinstance(raw_value, str):
        raise DomainError(
            code="INVALID_FIELD",
            message="Invalid timezone identifier.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"timezone": ["Enter a valid IANA timezone (e.g. Asia/Kolkata)."]},
        )
    tz_name = raw_value.strip()
    if len(tz_name) > 64:
        raise DomainError(
            code="INVALID_FIELD",
            message="Invalid timezone identifier.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"timezone": ["Enter a valid IANA timezone."]},
        )
    try:
        ZoneInfo(tz_name)
    except (ZoneInfoNotFoundError, ValueError) as err:
        raise DomainError(
            code="INVALID_FIELD",
            message="Invalid timezone identifier.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"timezone": ["Enter a valid IANA timezone (e.g. Asia/Kolkata)."]},
        ) from err
    return tz_name


def register_account(*, raw_data: Any, remote_addr: str) -> dict[str, Any]:
    """Self-register a new account (pending email verification & workspace creation)."""
    require_registration_enabled()
    data = reject_unknown_fields(raw_data, REGISTER_FIELDS)
    full_name = _validate_full_name(data.get("full_name"))
    email = _normalize_email(data.get("email"))
    password = _validate_new_password_pair(
        data.get("password"),
        data.get("password_confirm"),
        field_key="password",
    )

    consume_action_rate_limit(
        namespace="register_ip",
        identifier="global",
        remote_addr=remote_addr,
        limit=10,
        window_secs=900,
    )
    consume_action_rate_limit(
        namespace="register_email",
        identifier=email,
        remote_addr=remote_addr,
        limit=5,
        window_secs=900,
    )

    user_model = get_user_model()
    raw_token_to_send: str | None = None

    with transaction.atomic():
        exists = (
            UserAccount.objects.filter(email=email).exists()
            or user_model.objects.filter(email__iexact=email).exists()
        )
        if not exists:
            try:
                with transaction.atomic():
                    user = user_model.objects.create_user(
                        username=_generate_username(),
                        email=email,
                        password=password,
                        first_name=full_name,
                        is_active=True,
                        is_staff=False,
                        is_superuser=False,
                    )
                    UserAccount.objects.create(
                        user=user,
                        email=email,
                        email_verified=False,
                        is_org_admin=False,
                        session_version=1,
                    )
                    _, raw_token_to_send = issue_action_token(
                        kind=ActionTokenKind.EMAIL_VERIFY,
                        email=email,
                        user=user,
                        expires_in=get_token_expiry(ActionTokenKind.EMAIL_VERIFY),
                    )
            except IntegrityError:
                # Race condition on duplicate email: stay silent to avoid account enumeration.
                raw_token_to_send = None

    if raw_token_to_send is not None:
        send_verification_email(email=email, raw_token=raw_token_to_send)

    return {"accepted": True, "message": GENERIC_REGISTER_MESSAGE}


def verify_email_token(*, raw_data: Any, remote_addr: str) -> dict[str, Any]:
    """Consume a single-use EMAIL_VERIFY token atomically and mark email_verified=True."""
    data = reject_unknown_fields(raw_data, TOKEN_ONLY_FIELDS)
    raw_token = _validate_raw_token(data.get("token"))

    consume_action_rate_limit(
        namespace="verify_email",
        identifier="global",
        remote_addr=remote_addr,
        limit=20,
        window_secs=900,
    )

    token_hash = hash_action_token(raw_token)
    now = timezone.now()

    with transaction.atomic():
        token = (
            ActionToken.objects.select_for_update(of=("self",))
            .select_related("user")
            .filter(token_hash=token_hash, kind=ActionTokenKind.EMAIL_VERIFY)
            .first()
        )
        if (
            token is None
            or token.used_at is not None
            or token.revoked_at is not None
            or token.expires_at <= now
            or token.user is None
            or not token.user.is_active
        ):
            raise _invalid_token_error()

        if is_demo_user(token.user):
            raise _invalid_token_error()

        token.used_at = now
        token.save(update_fields=["used_at"])
        revoke_open_user_tokens(token.user, ActionTokenKind.EMAIL_VERIFY)

        updated = UserAccount.objects.filter(user_id=token.user_id).update(email_verified=True)
        if updated == 0:
            UserAccount.objects.create(
                user=token.user,
                email=token.email,
                email_verified=True,
                is_org_admin=False,
                session_version=1,
            )

    return {"verified": True, "message": "Email address verified."}


def resend_verification_email(*, raw_data: Any, remote_addr: str) -> dict[str, Any]:
    """Re-send a verification token for an unverified non-demo account without enumeration."""
    data = reject_unknown_fields(raw_data, EMAIL_ONLY_FIELDS)
    email = _normalize_email(data.get("email"))

    consume_action_rate_limit(
        namespace="resend_verify_ip",
        identifier="global",
        remote_addr=remote_addr,
        limit=10,
        window_secs=900,
    )
    consume_action_rate_limit(
        namespace="resend_verify_email",
        identifier=email,
        remote_addr=remote_addr,
        limit=5,
        window_secs=900,
    )

    raw_token_to_send: str | None = None
    with transaction.atomic():
        account = (
            UserAccount.objects.select_related("user")
            .filter(email=email, email_verified=False, user__is_active=True)
            .first()
        )
        if account is not None and not is_demo_user(account.user):
            revoke_open_user_tokens(account.user, ActionTokenKind.EMAIL_VERIFY)
            _, raw_token_to_send = issue_action_token(
                kind=ActionTokenKind.EMAIL_VERIFY,
                email=email,
                user=account.user,
                expires_in=get_token_expiry(ActionTokenKind.EMAIL_VERIFY),
            )

    if raw_token_to_send is not None:
        send_verification_email(email=email, raw_token=raw_token_to_send)

    return {"accepted": True, "message": GENERIC_RESEND_MESSAGE}


def request_password_reset(*, raw_data: Any, remote_addr: str) -> dict[str, Any]:
    """Initiate password reset for a non-demo active account without revealing existence."""
    data = reject_unknown_fields(raw_data, EMAIL_ONLY_FIELDS)
    email = _normalize_email(data.get("email"))

    consume_action_rate_limit(
        namespace="forgot_ip",
        identifier="global",
        remote_addr=remote_addr,
        limit=10,
        window_secs=900,
    )
    consume_action_rate_limit(
        namespace="forgot_email",
        identifier=email,
        remote_addr=remote_addr,
        limit=5,
        window_secs=900,
    )

    raw_token_to_send: str | None = None
    with transaction.atomic():
        account = (
            UserAccount.objects.select_related("user")
            .filter(email=email, user__is_active=True)
            .first()
        )
        if (
            account is not None
            and account.user.has_usable_password()
            and not is_demo_user(account.user)
        ):
            revoke_open_user_tokens(account.user, ActionTokenKind.PASSWORD_RESET)
            _, raw_token_to_send = issue_action_token(
                kind=ActionTokenKind.PASSWORD_RESET,
                email=email,
                user=account.user,
                expires_in=get_token_expiry(ActionTokenKind.PASSWORD_RESET),
            )

    if raw_token_to_send is not None:
        send_password_reset_email(email=email, raw_token=raw_token_to_send)

    return {"accepted": True, "message": GENERIC_FORGOT_MESSAGE}


def reset_password_with_token(*, raw_data: Any, remote_addr: str) -> dict[str, Any]:
    """Consume a single-use PASSWORD_RESET token, update password, and bump session_version."""
    data = reject_unknown_fields(raw_data, RESET_PASSWORD_FIELDS)
    raw_token = _validate_raw_token(data.get("token"))

    consume_action_rate_limit(
        namespace="reset_password",
        identifier="global",
        remote_addr=remote_addr,
        limit=15,
        window_secs=900,
    )

    token_hash = hash_action_token(raw_token)
    now = timezone.now()

    with transaction.atomic():
        token = (
            ActionToken.objects.select_for_update(of=("self",))
            .select_related("user")
            .filter(token_hash=token_hash, kind=ActionTokenKind.PASSWORD_RESET)
            .first()
        )
        if (
            token is None
            or token.used_at is not None
            or token.revoked_at is not None
            or token.expires_at <= now
            or token.user is None
            or not token.user.is_active
            or is_demo_user(token.user)
        ):
            raise _invalid_token_error()

        new_password = _validate_new_password_pair(
            data.get("new_password"),
            data.get("password_confirm"),
            field_key="new_password",
            user=token.user,
        )

        token.user.set_password(new_password)
        token.user.save(update_fields=["password"])

        updated = UserAccount.objects.filter(user_id=token.user_id).update(
            session_version=F("session_version") + 1
        )
        if updated == 0:
            UserAccount.objects.create(
                user=token.user,
                email=token.email,
                email_verified=False,
                is_org_admin=False,
                session_version=2,
            )

        token.used_at = now
        token.save(update_fields=["used_at"])
        revoke_open_user_tokens(token.user, ActionTokenKind.PASSWORD_RESET)

    return {"reset": True, "message": "Password updated. Sign in with your new password."}


def change_password_for_user(*, user: Any, raw_data: Any) -> int:
    """Verify current password, change to new password, and return bumped session_version."""
    if is_demo_user(user):
        raise DomainError(
            code="DEMO_READ_ONLY_IDENTITY",
            message="Password changes are disabled inside the interactive demo workspace.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    data = reject_unknown_fields(raw_data, CHANGE_PASSWORD_FIELDS)
    current_password = data.get("current_password")
    if not isinstance(current_password, str) or not current_password or len(current_password) > 256:
        raise DomainError(
            code="INVALID_FIELD",
            message="Enter your current password.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"current_password": ["This field is required."]},
        )
    user_model = get_user_model()
    with transaction.atomic():
        locked_user = user_model.objects.select_for_update().filter(pk=user.pk).first()
        if locked_user is None or not locked_user.is_active:
            raise DomainError(
                code="AUTH_REQUIRED",
                message="Your account is inactive.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        if not locked_user.check_password(current_password):
            raise DomainError(
                code="INVALID_CREDENTIALS",
                message="Current password is incorrect.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={"current_password": ["Current password is incorrect."]},
            )

        new_password = _validate_new_password_pair(
            data.get("new_password"),
            data.get("password_confirm"),
            field_key="new_password",
            user=locked_user,
        )
        locked_user.set_password(new_password)
        locked_user.save(update_fields=["password"])
        user.password = locked_user.password
        account = UserAccount.objects.select_for_update().filter(user_id=locked_user.pk).first()
        if account is None:
            account = UserAccount.objects.create(
                user=locked_user,
                email=None,
                email_verified=False,
                is_org_admin=False,
                session_version=2,
            )
            return account.session_version
        account.session_version += 1
        account.save(update_fields=["session_version"])
        return account.session_version


def create_workspace_for_user(*, user: Any, raw_data: Any) -> Membership:
    """Create a brand new isolated Organization, Plant, and BUYER/admin Membership."""
    require_registration_enabled()
    if is_demo_user(user):
        raise DomainError(
            code="DEMO_READ_ONLY_IDENTITY",
            message="Demo accounts cannot create organizations.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    data = reject_unknown_fields(raw_data, CREATE_WORKSPACE_FIELDS)
    org_name = validate_plain_note(
        data.get("organization_name"),
        field_name="organization_name",
        required=True,
        max_length=128,
    )
    if len(org_name) < 2:
        raise DomainError(
            code="INVALID_FIELD",
            message="Organization name must be at least 2 characters.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"organization_name": ["Enter at least 2 characters."]},
        )
    plant_code = normalize_ref(data.get("plant_code"), field_name="plant_code")
    plant_name = validate_plain_note(
        data.get("plant_name"),
        field_name="plant_name",
        required=True,
        max_length=128,
    )
    if len(plant_name) < 2:
        raise DomainError(
            code="INVALID_FIELD",
            message="Plant name must be at least 2 characters.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"plant_name": ["Enter at least 2 characters."]},
        )
    tz_name = _resolve_timezone(data.get("timezone"))

    with transaction.atomic():
        account = UserAccount.objects.select_for_update().filter(user_id=user.pk).first()
        if account is None or not account.email_verified:
            raise DomainError(
                code="EMAIL_NOT_VERIFIED",
                message="Verify your email address before creating a workspace.",
                status_code=status.HTTP_403_FORBIDDEN,
            )
        if Membership.objects.filter(user_id=user.pk).exists():
            raise DomainError(
                code="WORKSPACE_EXISTS",
                message="Your account is already assigned to a workspace.",
                status_code=status.HTTP_409_CONFLICT,
            )

        try:
            with transaction.atomic():
                org = Organization.objects.create(name=org_name, is_demo=False)
        except IntegrityError as err:
            raise DomainError(
                code="DUPLICATE_ORGANIZATION",
                message="An organization with this name already exists.",
                status_code=status.HTTP_409_CONFLICT,
                field_errors={"organization_name": ["Choose a different organization name."]},
            ) from err

        try:
            with transaction.atomic():
                plant = Plant.objects.create(
                    organization=org,
                    code=plant_code,
                    name=plant_name,
                    timezone=tz_name,
                )
        except IntegrityError as err:
            raise DomainError(
                code="DUPLICATE_PLANT",
                message="A plant with this code already exists.",
                status_code=status.HTTP_409_CONFLICT,
                field_errors={"plant_code": ["Choose a different plant code."]},
            ) from err

        display_name = (user.get_full_name() or user.first_name or user.get_username()).strip()
        try:
            with transaction.atomic():
                membership = Membership.objects.create(
                    user=user,
                    plant=plant,
                    role=Role.BUYER,
                    display_name=display_name[:128],
                    is_active=True,
                )
        except IntegrityError as err:
            raise DomainError(
                code="WORKSPACE_EXISTS",
                message="Your account is already assigned to a workspace.",
                status_code=status.HTTP_409_CONFLICT,
            ) from err

        account.is_org_admin = True
        account.save(update_fields=["is_org_admin"])
        return membership


def create_invitation(*, membership: Membership, raw_data: Any) -> dict[str, Any]:
    """Create a plant-and-role-bound invitation token (org admins of real orgs only)."""
    if membership.plant.organization.is_demo:
        raise DomainError(
            code="DEMO_READ_ONLY_IDENTITY",
            message="Invitations are disabled inside the interactive demo workspace.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    account = get_user_account(membership.user)
    if account is None or not account.is_org_admin:
        raise DomainError(
            code="ROLE_DENIED",
            message="Only organization administrators can send invitations.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    data = reject_unknown_fields(raw_data, CREATE_INVITE_FIELDS)
    email = _normalize_email(data.get("email"))

    role_raw = data.get("role")
    if not isinstance(role_raw, str) or role_raw.strip().upper() not in VALID_ROLES:
        raise DomainError(
            code="INVALID_FIELD",
            message="role must be BUYER, STORES, or QA.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"role": ["Choose BUYER, STORES, or QA."]},
        )
    role = role_raw.strip().upper()

    expires_raw = data.get("expires_hours", 72)
    if isinstance(expires_raw, bool) or not isinstance(expires_raw, int):
        raise DomainError(
            code="INVALID_FIELD",
            message="expires_hours must be an integer between 1 and 168.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"expires_hours": ["Enter an integer from 1 to 168."]},
        )
    if expires_raw < 1 or expires_raw > 168:
        raise DomainError(
            code="INVALID_FIELD",
            message="expires_hours must be between 1 and 168.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"expires_hours": ["Enter an integer from 1 to 168."]},
        )

    existing_account = UserAccount.objects.filter(email=email).first()
    if (
        existing_account is not None
        and Membership.objects.filter(user_id=existing_account.user_id).exists()
    ):
        raise DomainError(
            code="ALREADY_MEMBER",
            message="This email address already belongs to a workspace.",
            status_code=status.HTTP_409_CONFLICT,
        )

    now = timezone.now()
    with transaction.atomic():
        ActionToken.objects.filter(
            kind=ActionTokenKind.INVITE,
            email=email,
            plant=membership.plant,
            used_at__isnull=True,
            revoked_at__isnull=True,
        ).update(revoked_at=now)
        token, raw_token = issue_action_token(
            kind=ActionTokenKind.INVITE,
            email=email,
            plant=membership.plant,
            role=role,
            invited_by=membership,
            expires_in=timedelta(hours=expires_raw),
        )

    send_invitation_email(
        email=email,
        raw_token=raw_token,
        plant=membership.plant,
        role=role,
        expires_hours=expires_raw,
    )

    return {
        "id": str(token.id),
        "email": email,
        "role": role,
        "plant_code": membership.plant.code,
        "expires_at": token.expires_at.isoformat().replace("+00:00", "Z"),
    }


def accept_invitation(*, user: Any, raw_data: Any, remote_addr: str) -> tuple[Membership, bool]:
    """Atomically accept an INVITE token using ONLY the token's bound plant and role.

    Returns (membership, needs_login) where needs_login is True when a new account was created.
    """
    data = reject_unknown_fields(raw_data, ACCEPT_INVITE_FIELDS)
    raw_token = _validate_raw_token(data.get("token"))

    consume_action_rate_limit(
        namespace="accept_invite",
        identifier="global",
        remote_addr=remote_addr,
        limit=20,
        window_secs=900,
    )

    is_auth = (
        user is not None
        and getattr(user, "is_authenticated", False)
        and getattr(user, "is_active", False)
    )
    if is_auth and is_demo_user(user):
        raise DomainError(
            code="DEMO_READ_ONLY_IDENTITY",
            message="Demo accounts cannot accept invitations.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    token_hash = hash_action_token(raw_token)
    now = timezone.now()
    user_model = get_user_model()

    with transaction.atomic():
        token = (
            ActionToken.objects.select_for_update(of=("self",))
            .select_related("plant", "plant__organization")
            .filter(token_hash=token_hash, kind=ActionTokenKind.INVITE)
            .first()
        )
        if (
            token is None
            or token.used_at is not None
            or token.revoked_at is not None
            or token.expires_at <= now
            or token.plant is None
            or token.role not in VALID_ROLES
            or token.plant.organization.is_demo
        ):
            raise _invalid_token_error()

        if is_auth:
            account = UserAccount.objects.select_for_update().filter(user_id=user.pk).first()
            if account is None or (account.email or "").lower() != token.email.lower():
                raise DomainError(
                    code="EMAIL_MISMATCH",
                    message="This invitation was issued for a different email address.",
                    status_code=status.HTTP_403_FORBIDDEN,
                )
            if Membership.objects.filter(user_id=user.pk).exists():
                raise DomainError(
                    code="WORKSPACE_EXISTS",
                    message="Your account is already assigned to a workspace.",
                    status_code=status.HTTP_409_CONFLICT,
                )
            account.email_verified = True
            account.save(update_fields=["email_verified"])
            display_name = (user.get_full_name() or user.first_name or user.get_username()).strip()
            membership = Membership.objects.create(
                user=user,
                plant=token.plant,
                role=token.role,
                display_name=display_name[:128],
                is_active=True,
            )
            needs_login = False
        else:
            if UserAccount.objects.filter(email=token.email).exists():
                raise DomainError(
                    code="ACCOUNT_EXISTS",
                    message="An account already exists for this email. Sign in first to accept.",
                    status_code=status.HTTP_409_CONFLICT,
                )
            full_name = _validate_full_name(data.get("full_name"))
            password = _validate_new_password_pair(
                data.get("password"),
                data.get("password_confirm"),
                field_key="password",
            )
            try:
                with transaction.atomic():
                    new_user = user_model.objects.create_user(
                        username=_generate_username(),
                        email=token.email,
                        password=password,
                        first_name=full_name,
                        is_active=True,
                        is_staff=False,
                        is_superuser=False,
                    )
                    UserAccount.objects.create(
                        user=new_user,
                        email=token.email,
                        email_verified=True,
                        is_org_admin=False,
                        session_version=1,
                    )
                    membership = Membership.objects.create(
                        user=new_user,
                        plant=token.plant,
                        role=token.role,
                        display_name=full_name,
                        is_active=True,
                    )
            except IntegrityError as err:
                raise DomainError(
                    code="ACCOUNT_EXISTS",
                    message="An account already exists for this email. Sign in first to accept.",
                    status_code=status.HTTP_409_CONFLICT,
                ) from err
            needs_login = True

        token.used_at = now
        token.save(update_fields=["used_at"])

    return (
        Membership.objects.select_related("plant", "plant__organization", "user").get(
            pk=membership.pk
        ),
        needs_login,
    )
