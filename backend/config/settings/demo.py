"""Local loopback demonstration settings for AlloyFlow."""

import os

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403
from .base import env_bool, env_list

DEBUG = False

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
if not SECRET_KEY or SECRET_KEY.startswith("REPLACE_WITH_") or len(SECRET_KEY) < 32:
    raise ImproperlyConfigured(
        "DJANGO_SECRET_KEY must be set to a random value of at least 32 characters."
    )

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", ["localhost", "127.0.0.1"])
CSRF_TRUSTED_ORIGINS = env_list(
    "DJANGO_CSRF_TRUSTED_ORIGINS",
    ["http://localhost:8090", "http://127.0.0.1:8090"],
)

cookie_secure = env_bool("ALLOYFLOW_COOKIE_SECURE", False)
SESSION_COOKIE_SECURE = cookie_secure
CSRF_COOKIE_SECURE = cookie_secure

postgres_password = os.environ.get("POSTGRES_PASSWORD", "")
if not postgres_password or postgres_password.startswith("REPLACE_WITH_"):
    raise ImproperlyConfigured("POSTGRES_PASSWORD must be set to a non-placeholder value.")

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("POSTGRES_DB", "alloyflow"),
        "USER": os.environ.get("POSTGRES_USER", "af_runtime"),
        "PASSWORD": postgres_password,
        "HOST": os.environ.get("POSTGRES_HOST", "db"),
        "PORT": os.environ.get("POSTGRES_PORT", "5432"),
        "CONN_MAX_AGE": 60,
        "CONN_HEALTH_CHECKS": True,
        "OPTIONS": {
            "connect_timeout": 5,
        },
    }
}

ALLOYFLOW_DEMO_ENABLED = env_bool("ALLOYFLOW_DEMO_ENABLED", True)
ALLOYFLOW_REGISTRATION_ENABLED = env_bool("ALLOYFLOW_REGISTRATION_ENABLED", True)
ALLOYFLOW_PUBLIC_BASE_URL = os.environ.get("ALLOYFLOW_PUBLIC_BASE_URL", "http://localhost:8090")
EMAIL_BACKEND = "django.core.mail.backends.console.EmailBackend"
