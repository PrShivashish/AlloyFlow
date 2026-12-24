"""Render-only synthetic reviewer environment."""

import os
import re

from django.core.exceptions import ImproperlyConfigured

host = os.environ["RENDER_EXTERNAL_HOSTNAME"]
if not re.fullmatch(r"[a-z0-9-]+\.onrender\.com", host):
    raise ImproperlyConfigured("Unexpected demo host")
os.environ.update(
    DJANGO_ALLOWED_HOSTS=host,
    DJANGO_CSRF_TRUSTED_ORIGINS=f"https://{host}",
    ALLOYFLOW_PUBLIC_BASE_URL=f"https://{host}",
    ALLOYFLOW_DEMO_ENABLED="true",
    ALLOYFLOW_REGISTRATION_ENABLED="false",
    POSTGRES_SSLMODE="verify-full",
)

from .production import *  # noqa: E402,F403
from .production import DATABASES, MIDDLEWARE  # noqa: E402

if DATABASES["default"]["USER"] != "af_runtime":
    raise ImproperlyConfigured("Restricted demo role required")
DATABASES["default"]["CONN_MAX_AGE"] = 0
ROOT_URLCONF = "config.demo_urls"
SECURE_HSTS_SECONDS = 3600
SECURE_HSTS_PRELOAD = False
SECURE_HSTS_INCLUDE_SUBDOMAINS = False
SESSION_COOKIE_NAME = "__Host-af_session"
CSRF_COOKIE_NAME = "__Host-af_csrf"
ALLOYFLOW_DEMO_MAX_ACTIVE = 10
ALLOYFLOW_DEMO_IDLE_MINUTES = 30
ALLOYFLOW_DEMO_ABSOLUTE_MINUTES = 90
ALLOYFLOW_DEMO_MAX_ORDERS_PER_WORKSPACE = 20
ALLOYFLOW_DEMO_MAX_RECEIPTS_PER_WORKSPACE = 60
MIDDLEWARE = [*MIDDLEWARE, "config.demo_urls.VisitorCookie"]
