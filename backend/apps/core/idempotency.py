"""Atomic idempotency key reservation, fingerprinting, and replay helpers."""

import hashlib
import json
import uuid
from typing import Any

from django.db import IntegrityError, transaction
from rest_framework import status

from .errors import DomainError
from .models import ActionKey


def canonical_fingerprint(
    operation: str,
    target_id: str | uuid.UUID | None,
    payload: dict[str, Any],
    *,
    if_match_version: int | None = None,
) -> str:
    """Compute SHA-256 hex digest over canonical operation, target, version, and payload."""
    canonical = {
        "operation": operation,
        "target_id": str(target_id) if target_id is not None else None,
        "if_match_version": if_match_version,
        "payload": payload,
    }
    encoded = json.dumps(
        canonical,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def reserve_action_key(
    *,
    plant: Any,
    user: Any,
    key: str,
    operation: str,
    fingerprint: str,
    request_id: str,
) -> tuple[ActionKey | None, dict[str, Any] | None]:
    """Reserve an ActionKey via savepoint or return an authorized replay payload.

    Caller MUST have already verified active membership, role, and target ownership
    before calling this helper.
    """
    try:
        with transaction.atomic():
            action_key = ActionKey.objects.create(
                plant=plant,
                user=user,
                key=key,
                operation=operation,
                request_fingerprint=fingerprint,
                response_payload={},
            )
            return action_key, None
    except IntegrityError:
        existing = ActionKey.objects.filter(plant=plant, user=user, key=key).first()
        if existing is None:
            raise
        if existing.operation != operation or existing.request_fingerprint != fingerprint:
            raise DomainError(
                code="KEY_CONFLICT",
                message="This Idempotency-Key was already used with different request details.",
                status_code=status.HTTP_409_CONFLICT,
            ) from None
        replay_body = dict(existing.response_payload)
        replay_body["replayed"] = True
        replay_body["request_id"] = request_id
        return None, replay_body


def finalize_action_key(
    *,
    action_key: ActionKey,
    outcome_id: uuid.UUID,
    order_id: uuid.UUID,
    committed_version: int,
    response_payload: dict[str, Any],
) -> None:
    """Persist committed outcome metadata onto a reserved ActionKey inside the transaction."""
    stored_payload = {
        k: v for k, v in response_payload.items() if k not in {"replayed", "request_id"}
    }
    action_key.outcome_id = outcome_id
    action_key.order_id = order_id
    action_key.committed_version = committed_version
    action_key.response_payload = stored_payload
    action_key.save(
        update_fields=["outcome_id", "order_id", "committed_version", "response_payload"]
    )
