"""PostgreSQL lock timeout and contention error helpers."""

from collections.abc import Iterator
from contextlib import contextmanager

from django.conf import settings
from django.db import connection, transaction
from rest_framework import status

from .errors import DomainError

LOCK_TIMEOUT_SQLSTATES = frozenset({"55P03", "40P01"})


@contextmanager
def consistent_read() -> Iterator[None]:
    """Keep the page, version, balances and case counts on one PostgreSQL snapshot."""
    # The isolation statement must be first. Django TestCase already wraps tests
    # in a transaction. durable=True prevents accidental nesting in normal views.
    outermost = not connection.in_atomic_block
    with transaction.atomic(durable=True):
        if outermost:
            with connection.cursor() as cursor:
                cursor.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        yield


def set_local_lock_timeout(timeout_ms: int | None = None) -> None:
    """Apply transaction-local lock_timeout inside the current PostgreSQL transaction."""
    if connection.vendor != "postgresql":
        return
    ms = int(timeout_ms if timeout_ms is not None else settings.ALLOYFLOW_LOCK_TIMEOUT_MS)
    if ms <= 0:
        ms = 5000
    with connection.cursor() as cursor:
        cursor.execute("SELECT set_config('lock_timeout', %s, true)", [f"{ms}ms"])


def is_lock_or_deadlock_error(exc: Exception) -> bool:
    """Return True when a DB exception represents lock_not_available or deadlock."""
    cause = getattr(exc, "__cause__", None) or exc
    sqlstate = getattr(cause, "sqlstate", None) or getattr(cause, "pgcode", None)
    if sqlstate in LOCK_TIMEOUT_SQLSTATES:
        return True
    name = type(cause).__name__
    return name in {"LockNotAvailable", "DeadlockDetected"}


def service_busy_error() -> DomainError:
    """Return canonical 503 SERVICE_BUSY error with Retry-After: 1."""
    return DomainError(
        code="SERVICE_BUSY",
        message="This order is temporarily busy processing another update. Retry in a moment.",
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        retry_after=1,
    )
