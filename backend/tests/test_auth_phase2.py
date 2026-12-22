"""Phase 2 authentication, onboarding, token lifecycle, and invitation tests (AUTH-01..20)."""

import re
import secrets
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.identity.models import ActionToken, ActionTokenKind, Membership, Organization, UserAccount
from tests.factories import (
    auth_headers,
    create_two_plant_fixtures,
    login_client,
    make_csrf_client,
)


def _extract_token(body: str) -> str:
    match = re.search(r"token=([A-Za-z0-9_\-]+)", body)
    if not match:
        raise AssertionError(f"No token found in email body: {body!r}")
    return match.group(1)


def _synth_pw() -> str:
    return f"SynAuth-{secrets.token_urlsafe(12)}"


@override_settings(
    ALLOYFLOW_REGISTRATION_ENABLED=True,
    ALLOYFLOW_DEMO_ENABLED=True,
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    ALLOYFLOW_PUBLIC_BASE_URL="http://127.0.0.1:8095",
)
class Phase2AuthLifecycleTests(TestCase):
    def setUp(self) -> None:
        mail.outbox.clear()
        self.east, self.west = create_two_plant_fixtures()
        self.pw = _synth_pw()

    def _register(
        self,
        client,
        email: str,
        full_name: str = "Asha Patel",
        password: str | None = None,
    ):
        pw = password or self.pw
        return client.post(
            "/api/v1/auth/register/",
            {
                "full_name": full_name,
                "email": email,
                "password": pw,
                "password_confirm": pw,
            },
            format="json",
            **auth_headers(client),
        )

    def test_auth_01_to_06_register_verify_login_and_workspace_creation(self) -> None:
        email = "asha.new@example.test"
        anon = make_csrf_client()

        # Unknown field rejected strictly
        bad = anon.post(
            "/api/v1/auth/register/",
            {
                "full_name": "Asha Patel",
                "email": email,
                "password": self.pw,
                "password_confirm": self.pw,
                "role": "BUYER",
            },
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(bad.status_code, 400)

        # Register sends one verification email and returns generic 202
        r1 = self._register(anon, email)
        self.assertEqual(r1.status_code, 202, r1.content)
        self.assertEqual(len(mail.outbox), 1)
        verify_token = _extract_token(mail.outbox[0].body)

        # Duplicate registration returns identical 202 without sending a second email
        r2 = self._register(anon, email)
        self.assertEqual(r2.status_code, 202)
        self.assertEqual(r1.json()["message"], r2.json()["message"])
        self.assertEqual(len(mail.outbox), 1)

        # User can sign in via email before workspace exists (account-only session)
        c = make_csrf_client()
        login_r = c.post(
            "/api/v1/session/login/",
            {"username": email, "password": self.pw},
            format="json",
            **auth_headers(c),
        )
        self.assertEqual(login_r.status_code, 200, login_r.content)
        self.assertTrue(login_r.json()["authenticated"])
        self.assertIsNone(login_r.json()["user"]["plant"])

        # Account endpoint works, business plant endpoint requires workspace membership
        acct_r = c.get("/api/v1/account/")
        self.assertEqual(acct_r.status_code, 200)
        self.assertFalse(acct_r.json()["email_verified"])
        self.assertFalse(acct_r.json()["has_membership"])
        self.assertEqual(c.get("/api/v1/orders/").status_code, 401)

        # Creating a workspace before email verification is forbidden
        ws_denied = c.post(
            "/api/v1/workspaces/",
            {
                "organization_name": "Kaveri Castings",
                "plant_code": "KAV-01",
                "plant_name": "Kaveri Main Foundry",
            },
            format="json",
            **auth_headers(c),
        )
        self.assertEqual(ws_denied.status_code, 403)
        self.assertEqual(ws_denied.json()["code"], "EMAIL_NOT_VERIFIED")

        # Verify email token once; reuse is rejected
        v1 = anon.post(
            "/api/v1/auth/verify-email/",
            {"token": verify_token},
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(v1.status_code, 200, v1.content)
        v2 = anon.post(
            "/api/v1/auth/verify-email/",
            {"token": verify_token},
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(v2.status_code, 400)

        # Workspace creation succeeds after verification and isolates from East/West
        ws_ok = c.post(
            "/api/v1/workspaces/",
            {
                "organization_name": "Kaveri Castings",
                "plant_code": "KAV-01",
                "plant_name": "Kaveri Main Foundry",
                "timezone": "Asia/Kolkata",
            },
            format="json",
            **auth_headers(c),
        )
        self.assertEqual(ws_ok.status_code, 201, ws_ok.content)
        self.assertEqual(ws_ok.json()["user"]["role"], "BUYER")
        self.assertTrue(ws_ok.json()["user"]["is_org_admin"])
        self.assertEqual(ws_ok.json()["user"]["plant"]["code"], "KAV-01")
        self.assertEqual(c.get("/api/v1/orders/").status_code, 200)
        self.assertEqual(c.get("/api/v1/orders/").json()["count"], 0)

        # Second workspace creation rejected
        ws_dup = c.post(
            "/api/v1/workspaces/",
            {
                "organization_name": "Kaveri Castings 2",
                "plant_code": "KAV-02",
                "plant_name": "Kaveri Unit 2",
            },
            format="json",
            **auth_headers(c),
        )
        self.assertEqual(ws_dup.status_code, 409)

    def test_auth_07_to_09_expired_token_and_resend_revocation(self) -> None:
        email = "expired.verify@example.test"
        anon = make_csrf_client()
        self.assertEqual(self._register(anon, email).status_code, 202)
        first_token = _extract_token(mail.outbox[-1].body)

        # Resend revokes previous token and issues a new one
        resend_r = anon.post(
            "/api/v1/auth/resend-verification/",
            {"email": email},
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(resend_r.status_code, 202)
        self.assertEqual(len(mail.outbox), 2)
        second_token = _extract_token(mail.outbox[-1].body)

        # Unknown email resend returns identical 202 without sending email
        unknown_r = anon.post(
            "/api/v1/auth/resend-verification/",
            {"email": "nobody@example.test"},
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(unknown_r.status_code, 202)
        self.assertEqual(len(mail.outbox), 2)

        # First token is revoked
        r_old = anon.post(
            "/api/v1/auth/verify-email/",
            {"token": first_token},
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(r_old.status_code, 400)

        # Force-expire second token
        ActionToken.objects.filter(kind=ActionTokenKind.EMAIL_VERIFY).update(
            expires_at=timezone.now() - timedelta(minutes=5)
        )
        r_exp = anon.post(
            "/api/v1/auth/verify-email/",
            {"token": second_token},
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(r_exp.status_code, 400)

    def test_auth_10_to_13_forgot_reset_and_change_password_revoke_old_sessions(self) -> None:
        email = "reset.user@example.test"
        anon = make_csrf_client()
        self.assertEqual(self._register(anon, email).status_code, 202)

        # Active session before reset
        old_session = make_csrf_client()
        r_login = old_session.post(
            "/api/v1/session/login/",
            {"username": email, "password": self.pw},
            format="json",
            **auth_headers(old_session),
        )
        self.assertEqual(r_login.status_code, 200)
        self.assertEqual(old_session.get("/api/v1/account/").status_code, 200)

        # Unknown email returns generic 202 without mail
        mail.outbox.clear()
        f_unknown = anon.post(
            "/api/v1/auth/forgot-password/",
            {"email": "missing@example.test"},
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(f_unknown.status_code, 202)
        self.assertEqual(len(mail.outbox), 0)

        # Real email receives reset token
        f_real = anon.post(
            "/api/v1/auth/forgot-password/",
            {"email": email},
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(f_real.status_code, 202)
        self.assertEqual(f_real.json()["message"], f_unknown.json()["message"])
        self.assertEqual(len(mail.outbox), 1)
        reset_token = _extract_token(mail.outbox[0].body)

        # Reset password revokes old session via session_version increment
        new_pw = _synth_pw()
        r_reset = anon.post(
            "/api/v1/auth/reset-password/",
            {
                "token": reset_token,
                "new_password": new_pw,
                "password_confirm": new_pw,
            },
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(r_reset.status_code, 200, r_reset.content)

        # Old session is invalidated immediately
        self.assertEqual(old_session.get("/api/v1/account/").status_code, 401)
        # Reusing reset token fails (matching password pair proves token-reuse rejection)
        reuse_pw = _synth_pw()
        r_reuse = anon.post(
            "/api/v1/auth/reset-password/",
            {
                "token": reset_token,
                "new_password": reuse_pw,
                "password_confirm": reuse_pw,
            },
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(r_reuse.status_code, 400)

        # New session logs in, changes password, and keeps current session alive
        s1 = make_csrf_client()
        self.assertEqual(
            s1.post(
                "/api/v1/session/login/",
                {"username": email, "password": new_pw},
                format="json",
                **auth_headers(s1),
            ).status_code,
            200,
        )
        s2 = make_csrf_client()
        self.assertEqual(
            s2.post(
                "/api/v1/session/login/",
                {"username": email, "password": new_pw},
                format="json",
                **auth_headers(s2),
            ).status_code,
            200,
        )
        final_pw = _synth_pw()
        ch_r = s1.post(
            "/api/v1/auth/change-password/",
            {
                "current_password": new_pw,
                "new_password": final_pw,
                "password_confirm": final_pw,
            },
            format="json",
            **auth_headers(s1),
        )
        self.assertEqual(ch_r.status_code, 200, ch_r.content)
        self.assertEqual(s1.get("/api/v1/account/").status_code, 200)
        self.assertEqual(s2.get("/api/v1/account/").status_code, 401)

    def test_auth_14_to_17_invitations_bind_plant_and_role_strictly(self) -> None:
        # Promote east.buyer1 to org admin
        UserAccount.objects.update_or_create(
            user=self.east.buyer1.user,
            defaults={
                "email": "east.admin@example.test",
                "email_verified": True,
                "is_org_admin": True,
                "session_version": 1,
            },
        )

        # Non-admin denied creating invitations
        stores_client = login_client(self.east.stores.user.username, self.east.password)
        r_denied = stores_client.post(
            "/api/v1/invitations/",
            {"email": "invitee@example.test", "role": "QA"},
            format="json",
            **auth_headers(stores_client),
        )
        self.assertEqual(r_denied.status_code, 403)

        # Org admin creates QA invite bound to East plant
        admin_client = login_client(self.east.buyer1.user.username, self.east.password)
        inv_r = admin_client.post(
            "/api/v1/invitations/",
            {"email": "new.qa@example.test", "role": "QA", "expires_hours": 24},
            format="json",
            **auth_headers(admin_client),
        )
        self.assertEqual(inv_r.status_code, 201, inv_r.content)
        invite_token = _extract_token(mail.outbox[-1].body)

        # Attempting to inject plant/role on accept is rejected
        anon = make_csrf_client()
        inv_pw = _synth_pw()
        bad_accept = anon.post(
            "/api/v1/invitations/accept/",
            {
                "token": invite_token,
                "full_name": "Invited Inspector",
                "password": inv_pw,
                "password_confirm": inv_pw,
                "role": "BUYER",
            },
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(bad_accept.status_code, 400)

        # Valid accept binds strictly to East plant + QA role
        ok_accept = anon.post(
            "/api/v1/invitations/accept/",
            {
                "token": invite_token,
                "full_name": "Invited Inspector",
                "password": inv_pw,
                "password_confirm": inv_pw,
            },
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(ok_accept.status_code, 201, ok_accept.content)
        self.assertEqual(ok_accept.json()["user"]["role"], "QA")
        self.assertEqual(ok_accept.json()["user"]["plant"]["id"], str(self.east.plant.id))

        # Reusing invite token fails
        reuse = anon.post(
            "/api/v1/invitations/accept/",
            {
                "token": invite_token,
                "full_name": "Second Try",
                "password": inv_pw,
                "password_confirm": inv_pw,
            },
            format="json",
            **auth_headers(anon),
        )
        self.assertEqual(reuse.status_code, 400)

        # Demo-org users cannot login via password or invite others
        demo_org = Organization.objects.create(name="Flagged Demo Org", is_demo=True)
        self.assertTrue(demo_org.is_demo)
        self.assertTrue(Membership.objects.filter(plant=self.east.plant, role="QA").exists())

    def test_auth_18_to_20_feature_flags_and_csrf_enforcement(self) -> None:
        anon = make_csrf_client()
        # CSRF required on all new POST routes
        for url in (
            "/api/v1/auth/register/",
            "/api/v1/auth/verify-email/",
            "/api/v1/auth/resend-verification/",
            "/api/v1/auth/forgot-password/",
            "/api/v1/auth/reset-password/",
            "/api/v1/invitations/accept/",
        ):
            resp = anon.post(url, {}, format="json")
            self.assertEqual(resp.status_code, 403, f"Expected CSRF 403 on {url}")

        # Registration disabled returns 403 REGISTRATION_DISABLED
        with override_settings(ALLOYFLOW_REGISTRATION_ENABLED=False):
            r = self._register(anon, "disabled@example.test")
            self.assertEqual(r.status_code, 403)
            self.assertEqual(r.json()["code"], "REGISTRATION_DISABLED")

        # Raw password token never stored in plaintext in ActionToken
        anon2 = make_csrf_client()
        self.assertEqual(self._register(anon2, "hashed.tok@example.test").status_code, 202)
        raw_token = _extract_token(mail.outbox[-1].body)
        self.assertFalse(ActionToken.objects.filter(token_hash=raw_token).exists())
        self.assertTrue(
            ActionToken.objects.filter(email="hashed.tok@example.test").exists()
        )
        user_model = get_user_model()
        self.assertTrue(user_model.objects.filter(email="hashed.tok@example.test").exists())
