"""Worker-safe PostgreSQL rate limiting for login, auth, and demo endpoints."""

import hashlib
import math
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import status

from apps.core.errors import DomainError

from .models import LoginAttempt


def _bucket_key(namespace: str, identifier: str, remote_addr: str) -> str:
    raw = f"{namespace}|{identifier.strip().lower()}|{remote_addr.strip()}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _login_bucket_key(username: str, remote_addr: str) -> str:
    # Preserve exact P0 key derivation for login buckets.
    raw = f"{username.strip().lower()}|{remote_addr.strip()}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def check_login_rate_limit(username: str, remote_addr: str) -> None:
    """Raise 429 RATE_LIMITED if failed attempts exceed the configured window limit."""
    limit = int(settings.ALLOYFLOW_LOGIN_RATE_LIMIT)
    window_secs = int(settings.ALLOYFLOW_LOGIN_RATE_WINDOW_SECONDS)
    key = _login_bucket_key(username, remote_addr)
    _check_bucket(
        key=key,
        limit=limit,
        window_secs=window_secs,
        message="Too many failed sign-in attempts. Wait before trying again.",
    )


def record_failed_login(username: str, remote_addr: str) -> None:
    """Atomically increment the failed login bucket for (username, remote_addr)."""
    window_secs = int(settings.ALLOYFLOW_LOGIN_RATE_WINDOW_SECONDS)
    key = _login_bucket_key(username, remote_addr)
    _increment_bucket(key=key, window_secs=window_secs)


def clear_login_attempts(username: str, remote_addr: str) -> None:
    """Clear the failed login counter on successful authentication."""
    key = _login_bucket_key(username, remote_addr)
    LoginAttempt.objects.filter(bucket_key=key).delete()


def consume_action_rate_limit(
    *,
    namespace: str,
    identifier: str,
    remote_addr: str,
    limit: int,
    window_secs: int,
    message: str = "Too many requests. Wait before trying again.",
) -> None:
    """Atomically check and consume one slot from a PostgreSQL rate-limit bucket."""
    key = _bucket_key(namespace, identifier, remote_addr)
    now = timezone.now()

    with transaction.atomic():
        bucket = LoginAttempt.objects.select_for_update().filter(bucket_key=key).first()
        if bucket is None:
            try:
                with transaction.atomic():
                    LoginAttempt.objects.create(bucket_key=key, window_start=now, attempts=1)
                    return
            except IntegrityError:
                bucket = LoginAttempt.objects.select_for_update().filter(bucket_key=key).first()
                if bucket is None:
                    return

        elapsed = (now - bucket.window_start).total_seconds()
        if elapsed >= window_secs:
            bucket.window_start = now
            bucket.attempts = 1
            bucket.save(update_fields=["window_start", "attempts"])
            return

        if bucket.attempts >= limit:
            retry_after = max(1, math.ceil(window_secs - elapsed))
            raise DomainError(
                code="RATE_LIMITED",
                message=message,
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                retry_after=retry_after,
            )

        bucket.attempts += 1
        bucket.save(update_fields=["attempts"])


def _check_bucket(*, key: str, limit: int, window_secs: int, message: str) -> None:
    now = timezone.now()
    bucket = LoginAttempt.objects.filter(bucket_key=key).first()
    if bucket is None:
        return
    elapsed = (now - bucket.window_start).total_seconds()
    if elapsed >= window_secs:
        return
    if bucket.attempts >= limit:
        retry_after = max(1, math.ceil(window_secs - elapsed))
        raise DomainError(
            code="RATE_LIMITED",
            message=message,
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            retry_after=retry_after,
        )


def _increment_bucket(*, key: str, window_secs: int) -> None:
    now = timezone.now()
    with transaction.atomic():
        bucket = LoginAttempt.objects.select_for_update().filter(bucket_key=key).first()
        if bucket is None:
            try:
                with transaction.atomic():
                    LoginAttempt.objects.create(bucket_key=key, window_start=now, attempts=1)
                    return
            except IntegrityError:
                bucket = LoginAttempt.objects.select_for_update().filter(bucket_key=key).first()
                if bucket is None:
                    return

        if now - bucket.window_start >= timedelta(seconds=window_secs):
            bucket.window_start = now
            bucket.attempts = 1
        else:
            bucket.attempts += 1
        bucket.save(update_fields=["window_start", "attempts"])
