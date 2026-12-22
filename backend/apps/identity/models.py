"""Organization, Plant, Membership, UserAccount, ActionToken, DemoWorkspace, and rate limits."""

from django.conf import settings
from django.db import models

from apps.core.models import TimestampedUUIDModel


class Role(models.TextChoices):
    """Plant-scoped user roles in P0."""

    BUYER = "BUYER", "Buyer"
    STORES = "STORES", "Stores"
    QA = "QA", "QA"


class ActionTokenKind(models.TextChoices):
    """Single-use hashed token categories."""

    EMAIL_VERIFY = "EMAIL_VERIFY", "Email verification"
    PASSWORD_RESET = "PASSWORD_RESET", "Password reset"
    INVITE = "INVITE", "Workspace invitation"


class Organization(TimestampedUUIDModel):
    """Tenant organization owning one or more plants."""

    name = models.CharField(max_length=128, unique=True)
    is_demo = models.BooleanField(default=False, db_index=True)

    class Meta:
        ordering = ["name"]

    def __str__(self) -> str:
        return self.name


class Plant(TimestampedUUIDModel):
    """Isolated foundry/plant boundary."""

    organization = models.ForeignKey(
        Organization,
        on_delete=models.PROTECT,
        related_name="plants",
    )
    code = models.CharField(max_length=48, unique=True)
    name = models.CharField(max_length=128)
    timezone = models.CharField(max_length=64, default="Asia/Kolkata")

    class Meta:
        ordering = ["code"]

    def __str__(self) -> str:
        return f"{self.code} - {self.name}"


class Membership(TimestampedUUIDModel):
    """Single active plant and role assignment per user in P0."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="membership",
    )
    plant = models.ForeignKey(
        Plant,
        on_delete=models.PROTECT,
        related_name="memberships",
    )
    role = models.CharField(max_length=16, choices=Role.choices)
    display_name = models.CharField(max_length=128)
    is_active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(role__in=["BUYER", "STORES", "QA"]),
                name="identity_membership_role_valid",
            ),
        ]
        indexes = [
            models.Index(fields=["plant", "role", "is_active"], name="identity_member_plant_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.display_name} ({self.role} @ {self.plant.code})"


class UserAccount(TimestampedUUIDModel):
    """Phase 2 account metadata for verification, org-admin authority, and session revocation."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="account",
    )
    email = models.EmailField(max_length=254, unique=True, null=True, blank=True)
    email_verified = models.BooleanField(default=False)
    is_org_admin = models.BooleanField(default=False)
    session_version = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(email__isnull=True) | ~models.Q(email=""),
                name="identity_useraccount_email_not_empty",
            ),
            models.CheckConstraint(
                condition=models.Q(session_version__gte=1),
                name="identity_useraccount_sess_ver_pos",
            ),
        ]

    def __str__(self) -> str:
        return f"account:{self.user_id}"


class ActionToken(TimestampedUUIDModel):
    """Single-use SHA-256-hashed token for email verification, password reset, and invitations."""

    kind = models.CharField(max_length=16, choices=ActionTokenKind.choices)
    token_hash = models.CharField(max_length=64, unique=True)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="action_tokens",
    )
    email = models.EmailField(max_length=254)
    plant = models.ForeignKey(
        Plant,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="invitations",
    )
    role = models.CharField(max_length=16, blank=True, default="")
    invited_by = models.ForeignKey(
        Membership,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="sent_invitations",
    )
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(kind__in=["EMAIL_VERIFY", "PASSWORD_RESET", "INVITE"]),
                name="identity_actiontoken_kind_valid",
            ),
            models.CheckConstraint(
                condition=(
                    (~models.Q(kind="INVITE") & models.Q(role="") & models.Q(plant__isnull=True))
                    | (
                        models.Q(kind="INVITE")
                        & models.Q(role__in=["BUYER", "STORES", "QA"])
                        & models.Q(plant__isnull=False)
                    )
                ),
                name="identity_actiontoken_invite_bound",
            ),
            models.CheckConstraint(
                condition=models.Q(kind="INVITE") | models.Q(user__isnull=False),
                name="identity_actiontoken_user_required",
            ),
            models.CheckConstraint(
                condition=~models.Q(email=""),
                name="identity_actiontoken_email_not_empty",
            ),
        ]
        indexes = [
            models.Index(
                fields=["kind", "email", "expires_at"],
                name="identity_token_kind_email_idx",
            ),
            models.Index(fields=["user", "kind"], name="identity_token_user_kind_idx"),
        ]

    def __str__(self) -> str:
        return f"{self.kind}:{self.token_hash[:12]}"


class DemoWorkspace(TimestampedUUIDModel):
    """Isolated ephemeral interactive demo organization bound to three persona memberships."""

    organization = models.OneToOneField(
        Organization,
        on_delete=models.PROTECT,
        related_name="demo_workspace",
    )
    plant = models.OneToOneField(
        Plant,
        on_delete=models.PROTECT,
        related_name="demo_workspace",
    )
    buyer_membership = models.ForeignKey(
        Membership,
        on_delete=models.PROTECT,
        related_name="+",
    )
    stores_membership = models.ForeignKey(
        Membership,
        on_delete=models.PROTECT,
        related_name="+",
    )
    qa_membership = models.ForeignKey(
        Membership,
        on_delete=models.PROTECT,
        related_name="+",
    )
    visitor_hash = models.CharField(max_length=64, db_index=True)
    last_active_at = models.DateTimeField()
    expires_at = models.DateTimeField()
    idle_expires_at = models.DateTimeField()
    is_active = models.BooleanField(default=True, db_index=True)
    reset_count = models.PositiveIntegerField(default=0)

    class Meta:
        indexes = [
            models.Index(fields=["is_active", "expires_at"], name="identity_demo_active_exp_idx"),
            models.Index(
                fields=["is_active", "idle_expires_at"],
                name="identity_demo_active_idle_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"demo:{self.plant_id}:active={self.is_active}"


class LoginAttempt(TimestampedUUIDModel):
    """Worker-safe PostgreSQL bucket for bounded login and auth action throttling."""

    bucket_key = models.CharField(max_length=64, unique=True)
    window_start = models.DateTimeField()
    attempts = models.PositiveIntegerField(default=0)

    class Meta:
        indexes = [
            models.Index(fields=["window_start"], name="identity_login_window_idx"),
        ]

    def __str__(self) -> str:
        return f"login_bucket:{self.bucket_key[:12]}"
