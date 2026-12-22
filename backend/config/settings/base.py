"""Shared Django settings for AlloyFlow."""

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent


def env_bool(name: str, default: bool = False) -> bool:
    """Parse boolean environment variable safely."""
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: list[str] | None = None) -> list[str]:
    """Parse comma-separated environment variable into a stripped list."""
    raw = os.environ.get(name)
    if not raw:
        return list(default) if default is not None else []
    return [item.strip() for item in raw.split(",") if item.strip()]


def env_int(name: str, default: int) -> int:
    """Parse integer environment variable."""
    raw = os.environ.get(name)
    if not raw:
        return default
    return int(raw.strip())


DEBUG = False
APPEND_SLASH = True

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "rest_framework",
    "apps.core",
    "apps.identity",
    "apps.catalog",
    "apps.purchasing",
    "apps.receiving",
    "apps.quality",
    "apps.reconciliation",
    "apps.history",
    "apps.demo",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "apps.core.middleware.RequestIDMiddleware",
    "apps.core.middleware.NoStoreAPIMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES: list[dict[str, object]] = []

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 12},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = False
USE_TZ = True

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Request body ceiling (1 MiB)
DATA_UPLOAD_MAX_MEMORY_SIZE = 1_048_576
FILE_UPLOAD_MAX_MEMORY_SIZE = 1_048_576

# Session & CSRF defaults
SESSION_ENGINE = "django.contrib.sessions.backends.db"
SESSION_COOKIE_NAME = os.environ.get("ALLOYFLOW_SESSION_COOKIE_NAME", "sessionid")
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_AGE = 28_800  # 8 hours
SESSION_EXPIRE_AT_BROWSER_CLOSE = True

CSRF_COOKIE_NAME = os.environ.get("ALLOYFLOW_CSRF_COOKIE_NAME", "csrftoken")
CSRF_COOKIE_HTTPONLY = False  # SPA reads csrftoken and sends X-CSRFToken
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_FAILURE_VIEW = "apps.core.csrf.csrf_failure"

# Security headers
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

# Application rate-limit settings
ALLOYFLOW_LOGIN_RATE_LIMIT = env_int("ALLOYFLOW_LOGIN_RATE_LIMIT", 10)
ALLOYFLOW_LOGIN_RATE_WINDOW_SECONDS = env_int("ALLOYFLOW_LOGIN_RATE_WINDOW_SECONDS", 300)
ALLOYFLOW_LOCK_TIMEOUT_MS = env_int("ALLOYFLOW_LOCK_TIMEOUT_MS", 5000)

# Phase 2 identity, onboarding, and isolated interactive demo settings (fail-closed defaults)
ALLOYFLOW_DEMO_ENABLED = env_bool("ALLOYFLOW_DEMO_ENABLED", False)
ALLOYFLOW_REGISTRATION_ENABLED = env_bool("ALLOYFLOW_REGISTRATION_ENABLED", False)
ALLOYFLOW_DEMO_IDLE_MINUTES = env_int("ALLOYFLOW_DEMO_IDLE_MINUTES", 45)
ALLOYFLOW_DEMO_ABSOLUTE_MINUTES = env_int("ALLOYFLOW_DEMO_ABSOLUTE_MINUTES", 180)
ALLOYFLOW_DEMO_MAX_ACTIVE = env_int("ALLOYFLOW_DEMO_MAX_ACTIVE", 50)
ALLOYFLOW_DEMO_MAX_ORDERS_PER_WORKSPACE = env_int("ALLOYFLOW_DEMO_MAX_ORDERS_PER_WORKSPACE", 40)
ALLOYFLOW_DEMO_MAX_RECEIPTS_PER_WORKSPACE = env_int(
    "ALLOYFLOW_DEMO_MAX_RECEIPTS_PER_WORKSPACE", 100
)
ALLOYFLOW_PUBLIC_BASE_URL = os.environ.get("ALLOYFLOW_PUBLIC_BASE_URL", "http://localhost:8080")

# Local-only mail backend by default; never send external mail implicitly.
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
DEFAULT_FROM_EMAIL = "noreply@alloyflow.local"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
    ],
    "DEFAULT_PARSER_CLASSES": [
        "rest_framework.parsers.JSONParser",
    ],
    "EXCEPTION_HANDLER": "apps.core.errors.custom_exception_handler",
    "UNAUTHENTICATED_USER": None,
}

LOG_LEVEL = os.environ.get("DJANGO_LOG_LEVEL", "INFO").upper()

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "safe_json": {
            "format": "%(message)s",
        },
        "standard": {
            "format": "%(asctime)s %(levelname)s %(name)s %(message)s",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "standard",
        },
        "request_console": {
            "class": "logging.StreamHandler",
            "formatter": "safe_json",
        },
    },
    "loggers": {
        "alloyflow.request": {
            "handlers": ["request_console"],
            "level": LOG_LEVEL,
            "propagate": False,
        },
        "alloyflow": {
            "handlers": ["console"],
            "level": LOG_LEVEL,
            "propagate": False,
        },
        "django.request": {
            "handlers": ["console"],
            "level": "ERROR",
            "propagate": False,
        },
    },
    "root": {
        "handlers": ["console"],
        "level": "WARNING",
    },
}
