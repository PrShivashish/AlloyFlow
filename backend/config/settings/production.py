"""Production-hardened Django settings for AlloyFlow."""

import os

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403
from .base import env_bool, env_list

DEBUG = False

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY or SECRET_KEY.startswith("REPLACE_WITH_") or len(SECRET_KEY) < 50:
    raise ImproperlyConfigured(
        "DJANGO_SECRET_KEY must be set to a random value of at least 50 characters."
    )

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS")
if not ALLOWED_HOSTS or "*" in ALLOWED_HOSTS:
    raise ImproperlyConfigured("DJANGO_ALLOWED_HOSTS must be explicitly configured without '*'.")

CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS")
if not CSRF_TRUSTED_ORIGINS or any(
    not origin.startswith("https://") for origin in CSRF_TRUSTED_ORIGINS
):
    raise ImproperlyConfigured(
        "DJANGO_CSRF_TRUSTED_ORIGINS must contain explicit https:// origins."
    )

# Validate database configuration without exposing values
postgres_db = os.environ.get("POSTGRES_DB", "").strip()
postgres_user = os.environ.get("POSTGRES_USER", "").strip()
postgres_password = os.environ.get("POSTGRES_PASSWORD", "")
postgres_host = os.environ.get("POSTGRES_HOST", "").strip()
if not all((postgres_db, postgres_user, postgres_password, postgres_host)):
    raise ImproperlyConfigured(
        "POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD, and POSTGRES_HOST must be set."
    )
if postgres_user.lower() in {"postgres", "admin", "root", "superuser", "af_migrator"}:
    raise ImproperlyConfigured(
        "Production runtime must not connect as an administrative or migrator DB user."
    )
if postgres_password.startswith("REPLACE_WITH_"):
    raise ImproperlyConfigured("POSTGRES_PASSWORD must not use a placeholder value.")

postgres_sslmode = os.environ.get("POSTGRES_SSLMODE", "require").strip().lower() or "require"
if postgres_sslmode not in {"require", "verify-ca", "verify-full"}:
    raise ImproperlyConfigured(
        "POSTGRES_SSLMODE must be one of: require, verify-ca, verify-full."
    )

# HTTPS & cookie hardening (passes `manage.py check --deploy`)
SECURE_SSL_REDIRECT = True
SECURE_REDIRECT_EXEMPT = [r"^api/v1/health/$"]
SECURE_HSTS_SECONDS = 31_536_000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": postgres_db,
        "USER": postgres_user,
        "PASSWORD": postgres_password,
        "HOST": postgres_host,
        "PORT": os.environ.get("POSTGRES_PORT", "5432"),
        "CONN_MAX_AGE": 60,
        "CONN_HEALTH_CHECKS": True,
        "OPTIONS": {
            "connect_timeout": 5,
            "sslmode": postgres_sslmode,
        },
    }
}

# Production stays fail-closed unless explicitly enabled by deployment configuration.
ALLOYFLOW_DEMO_ENABLED = env_bool("ALLOYFLOW_DEMO_ENABLED", False)
ALLOYFLOW_REGISTRATION_ENABLED = env_bool("ALLOYFLOW_REGISTRATION_ENABLED", False)
ALLOYFLOW_PUBLIC_BASE_URL = os.environ.get("ALLOYFLOW_PUBLIC_BASE_URL", CSRF_TRUSTED_ORIGINS[0])
EMAIL_BACKEND = os.environ.get("EMAIL_BACKEND", "django.core.mail.backends.locmem.EmailBackend")
DEFAULT_FROM_EMAIL = os.environ.get("DEFAULT_FROM_EMAIL", "noreply@alloyflow.local")
EMAIL_HOST = os.environ.get("EMAIL_HOST", "")
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "587") or "587")
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", True)
EMAIL_USE_SSL = env_bool("EMAIL_USE_SSL", False)

_NON_DELIVERING_EMAIL_BACKENDS = {
    "django.core.mail.backends.locmem.EmailBackend",
    "django.core.mail.backends.console.EmailBackend",
    "django.core.mail.backends.dummy.EmailBackend",
}
if (
    ALLOYFLOW_REGISTRATION_ENABLED
    and EMAIL_BACKEND in _NON_DELIVERING_EMAIL_BACKENDS
    and not env_bool("ALLOYFLOW_ALLOW_NON_SMTP_EMAIL", False)
):
    raise ImproperlyConfigured(
        "ALLOYFLOW_REGISTRATION_ENABLED requires a delivering EMAIL_BACKEND "
        "(e.g. django.core.mail.backends.smtp.EmailBackend) in production."
    )
