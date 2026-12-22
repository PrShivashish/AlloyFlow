"""Test settings for AlloyFlow (PostgreSQL backend, fast hasher)."""

import os
import secrets

from .base import *  # noqa: F403
from .base import env_bool

DEBUG = False

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY") or f"test-{secrets.token_urlsafe(48)}"
ALLOWED_HOSTS = ["localhost", "127.0.0.1", "testserver"]
CSRF_TRUSTED_ORIGINS = ["http://localhost:8080", "http://127.0.0.1:8080", "http://testserver"]

SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.MD5PasswordHasher",
]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("POSTGRES_DB", "alloyflow"),
        "USER": os.environ.get("POSTGRES_USER", "alloyflow_app"),
        "PASSWORD": os.environ.get("POSTGRES_PASSWORD", ""),
        "HOST": os.environ.get("POSTGRES_HOST", "db"),
        "PORT": os.environ.get("POSTGRES_PORT", "5432"),
        "CONN_MAX_AGE": 0,
        "OPTIONS": {
            "connect_timeout": 5,
        },
    }
}

ALLOYFLOW_LOGIN_RATE_LIMIT = 10
ALLOYFLOW_LOGIN_RATE_WINDOW_SECONDS = 300

ALLOYFLOW_DEMO_ENABLED = env_bool("ALLOYFLOW_DEMO_ENABLED", True)
ALLOYFLOW_REGISTRATION_ENABLED = env_bool("ALLOYFLOW_REGISTRATION_ENABLED", True)
ALLOYFLOW_PUBLIC_BASE_URL = os.environ.get("ALLOYFLOW_PUBLIC_BASE_URL", "http://testserver")
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
