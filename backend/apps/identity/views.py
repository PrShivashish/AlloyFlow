"""Session, auth lifecycle, workspace creation, and invitation endpoints."""

from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.middleware.csrf import rotate_token
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.domain import reject_unknown_fields
from apps.core.errors import DomainError

from .auth import (
    DEMO_WORKSPACE_SESSION_KEY,
    SESSION_VERSION_KEY,
    attach_csrf_metadata,
    ensure_demo_workspace_active,
    get_active_membership,
    get_demo_workspace_for_membership,
    get_unauthenticated_session_payload,
    get_user_account,
    serialize_account_only_session,
    serialize_account_payload,
    serialize_session_user,
    stamp_session_version,
    verify_session_version,
)
from .models import Membership, UserAccount
from .services import (
    accept_invitation,
    change_password_for_user,
    create_invitation,
    create_workspace_for_user,
    register_account,
    request_password_reset,
    resend_verification_email,
    reset_password_with_token,
    verify_email_token,
)
from .throttling import check_login_rate_limit, clear_login_attempts, record_failed_login


def _remote_addr(request: Request) -> str:
    # Use REMOTE_ADDR directly; never blindly trust spoofed X-Forwarded-For headers.
    return str(request.META.get("REMOTE_ADDR", "") or "unknown")


@method_decorator(ensure_csrf_cookie, name="dispatch")
class SessionView(APIView):
    """Return signed-in state and always ensure the CSRF cookie is present."""

    permission_classes = [AllowAny]

    def get(self, request: Request) -> Response:
        user = request.user
        if user is None or not getattr(user, "is_authenticated", False) or not user.is_active:
            return Response(
                attach_csrf_metadata(get_unauthenticated_session_payload(), request),
                status=status.HTTP_200_OK,
            )

        if not verify_session_version(request._request, user):
            logout(request._request)
            return Response(
                attach_csrf_metadata(get_unauthenticated_session_payload(), request),
                status=status.HTTP_200_OK,
            )

        membership = (
            Membership.objects.select_related("plant", "plant__organization", "user")
            .filter(user=user, is_active=True)
            .first()
        )
        if membership is None:
            account = get_user_account(user)
            if account is not None and not Membership.objects.filter(user=user).exists():
                return Response(
                    attach_csrf_metadata(serialize_account_only_session(user, account), request),
                    status=status.HTTP_200_OK,
                )
            logout(request._request)
            return Response(
                attach_csrf_metadata(get_unauthenticated_session_payload(), request),
                status=status.HTTP_200_OK,
            )

        demo_workspace = None
        if membership.plant.organization.is_demo:
            ws = get_demo_workspace_for_membership(membership)
            try:
                demo_workspace = ensure_demo_workspace_active(ws)
            except DomainError:
                logout(request._request)
                return Response(
                    attach_csrf_metadata(get_unauthenticated_session_payload(), request),
                    status=status.HTTP_200_OK,
                )

        return Response(
            attach_csrf_metadata(
                serialize_session_user(membership, demo_workspace=demo_workspace),
                request,
            ),
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_protect, name="dispatch")
class LoginView(APIView):
    """Authenticate a user by username or email with CSRF, rate limiting, and rotation."""

    authentication_classes: list[type] = []
    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        data = reject_unknown_fields(request.data, {"username", "password"})
        username_raw = data.get("username")
        password_raw = data.get("password")

        if not isinstance(username_raw, str) or not isinstance(password_raw, str):
            raise DomainError(
                code="INVALID_FIELD",
                message="Username and password must be strings.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        identifier = username_raw.strip()
        if not identifier or not password_raw:
            raise DomainError(
                code="INVALID_FIELD",
                message="Enter both username and password.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={
                    k: ["This field is required."]
                    for k, v in (("username", identifier), ("password", password_raw))
                    if not v
                },
            )
        if len(identifier) > 254 or len(password_raw) > 256:
            raise DomainError(
                code="INVALID_FIELD",
                message="Username or password exceeds maximum length.",
                status_code=status.HTTP_400_BAD_REQUEST,
            )

        remote_addr = _remote_addr(request)
        check_login_rate_limit(identifier, remote_addr)

        auth_username = identifier
        if "@" in identifier:
            email_account = (
                UserAccount.objects.select_related("user")
                .filter(email=identifier.lower())
                .first()
            )
            if email_account is not None:
                auth_username = email_account.user.get_username()

        user = authenticate(request._request, username=auth_username, password=password_raw)
        if user is None or not user.is_active:
            record_failed_login(identifier, remote_addr)
            raise DomainError(
                code="INVALID_CREDENTIALS",
                message="Invalid username or password.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        membership = (
            Membership.objects.select_related("plant", "plant__organization", "user")
            .filter(user=user, is_active=True)
            .first()
        )
        if membership is not None:
            if membership.plant.organization.is_demo:
                record_failed_login(identifier, remote_addr)
                raise DomainError(
                    code="INVALID_CREDENTIALS",
                    message="Invalid username or password.",
                    status_code=status.HTTP_401_UNAUTHORIZED,
                )
            clear_login_attempts(identifier, remote_addr)
            login(request._request, user)
            request._request.session.pop(DEMO_WORKSPACE_SESSION_KEY, None)
            stamp_session_version(request._request, user)
            rotate_token(request._request)
            return Response(
                attach_csrf_metadata(serialize_session_user(membership), request),
                status=status.HTTP_200_OK,
            )

        # Allow self-registered users with UserAccount and no Membership yet to sign in
        # so they can inspect /api/v1/account/ and create their isolated workspace.
        account = get_user_account(user)
        if account is not None and not Membership.objects.filter(user=user).exists():
            clear_login_attempts(identifier, remote_addr)
            login(request._request, user)
            request._request.session.pop(DEMO_WORKSPACE_SESSION_KEY, None)
            stamp_session_version(request._request, user)
            rotate_token(request._request)
            return Response(
                attach_csrf_metadata(serialize_account_only_session(user, account), request),
                status=status.HTTP_200_OK,
            )

        record_failed_login(identifier, remote_addr)
        raise DomainError(
            code="INVALID_CREDENTIALS",
            message="Invalid username or password.",
            status_code=status.HTTP_401_UNAUTHORIZED,
        )


@method_decorator(csrf_protect, name="dispatch")
class LogoutView(APIView):
    """Clear the authenticated session with CSRF enforcement."""

    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        logout(request._request)
        return Response(
            attach_csrf_metadata(get_unauthenticated_session_payload(), request),
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_protect, name="dispatch")
class RegisterView(APIView):
    """Self-service registration gated by ALLOYFLOW_REGISTRATION_ENABLED."""

    authentication_classes: list[type] = []
    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        payload = register_account(raw_data=request.data, remote_addr=_remote_addr(request))
        return Response(payload, status=status.HTTP_202_ACCEPTED)


@method_decorator(csrf_protect, name="dispatch")
class VerifyEmailView(APIView):
    """Consume single-use email verification token."""

    authentication_classes: list[type] = []
    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        payload = verify_email_token(raw_data=request.data, remote_addr=_remote_addr(request))
        return Response(payload, status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class ResendVerificationView(APIView):
    """Resend email verification link without revealing account existence."""

    authentication_classes: list[type] = []
    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        payload = resend_verification_email(
            raw_data=request.data, remote_addr=_remote_addr(request)
        )
        return Response(payload, status=status.HTTP_202_ACCEPTED)


@method_decorator(csrf_protect, name="dispatch")
class ForgotPasswordView(APIView):
    """Request a single-use password reset link without revealing account existence."""

    authentication_classes: list[type] = []
    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        payload = request_password_reset(raw_data=request.data, remote_addr=_remote_addr(request))
        return Response(payload, status=status.HTTP_202_ACCEPTED)


@method_decorator(csrf_protect, name="dispatch")
class ResetPasswordView(APIView):
    """Consume single-use password reset token and revoke all existing sessions."""

    authentication_classes: list[type] = []
    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        payload = reset_password_with_token(
            raw_data=request.data, remote_addr=_remote_addr(request)
        )
        return Response(payload, status=status.HTTP_200_OK)


@method_decorator(csrf_protect, name="dispatch")
class ChangePasswordView(APIView):
    """Change password for an authenticated non-demo user and rotate session tokens."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        if not verify_session_version(request._request, request.user):
            logout(request._request)
            raise DomainError(
                code="AUTH_REQUIRED",
                message="Your session has expired. Sign in again.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        new_version = change_password_for_user(user=request.user, raw_data=request.data)
        update_session_auth_hash(request._request, request.user)
        request._request.session[SESSION_VERSION_KEY] = new_version
        rotate_token(request._request)
        return Response(
            attach_csrf_metadata(
                {"changed": True, "message": "Password updated."},
                request,
            ),
            status=status.HTTP_200_OK,
        )


class AccountView(APIView):
    """Return safe account context for authenticated users (with or without a workspace)."""

    permission_classes = [IsAuthenticated]

    def get(self, request: Request) -> Response:
        user = request.user
        if not getattr(user, "is_active", False):
            raise DomainError(
                code="AUTH_REQUIRED",
                message="Authentication required. Sign in to continue.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        if not verify_session_version(request._request, user):
            logout(request._request)
            raise DomainError(
                code="AUTH_REQUIRED",
                message="Your session has expired. Sign in again.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        membership = (
            Membership.objects.select_related("plant", "plant__organization", "user")
            .filter(user=user, is_active=True)
            .first()
        )
        demo_workspace = None
        if membership is not None and membership.plant.organization.is_demo:
            ws = get_demo_workspace_for_membership(membership)
            demo_workspace = ensure_demo_workspace_active(ws)
        elif membership is None and Membership.objects.filter(user=user).exists():
            raise DomainError(
                code="AUTH_REQUIRED",
                message="Your account is inactive or has no active plant assignment.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )

        account = get_user_account(user)
        return Response(
            serialize_account_payload(
                user=user,
                account=account,
                membership=membership,
                demo_workspace=demo_workspace,
            ),
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_protect, name="dispatch")
class CreateWorkspaceView(APIView):
    """Create a brand new isolated organization, plant, and BUYER admin membership."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        if not verify_session_version(request._request, request.user):
            logout(request._request)
            raise DomainError(
                code="AUTH_REQUIRED",
                message="Your session has expired. Sign in again.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        membership = create_workspace_for_user(user=request.user, raw_data=request.data)
        return Response(
            attach_csrf_metadata(serialize_session_user(membership), request),
            status=status.HTTP_201_CREATED,
        )


@method_decorator(csrf_protect, name="dispatch")
class CreateInvitationView(APIView):
    """Issue a plant-and-role-bound invitation email (org admins of real orgs only)."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request) -> Response:
        if not verify_session_version(request._request, request.user):
            logout(request._request)
            raise DomainError(
                code="AUTH_REQUIRED",
                message="Your session has expired. Sign in again.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        membership = get_active_membership(request.user)
        payload = create_invitation(membership=membership, raw_data=request.data)
        return Response(payload, status=status.HTTP_201_CREATED)


@method_decorator(csrf_protect, name="dispatch")
class AcceptInvitationView(APIView):
    """Consume an INVITE token and bind the user strictly to the token's plant and role."""

    permission_classes = [AllowAny]

    def post(self, request: Request) -> Response:
        if (
            request.user is not None
            and getattr(request.user, "is_authenticated", False)
            and not verify_session_version(request._request, request.user)
        ):
            logout(request._request)
            raise DomainError(
                code="AUTH_REQUIRED",
                message="Your session has expired. Sign in again.",
                status_code=status.HTTP_401_UNAUTHORIZED,
            )
        membership, needs_login = accept_invitation(
            user=request.user,
            raw_data=request.data,
            remote_addr=_remote_addr(request),
        )
        if needs_login:
            login(request._request, membership.user)
            request._request.session.pop(DEMO_WORKSPACE_SESSION_KEY, None)
            stamp_session_version(request._request, membership.user)
            rotate_token(request._request)
        return Response(
            attach_csrf_metadata(serialize_session_user(membership), request),
            status=status.HTTP_201_CREATED,
        )
