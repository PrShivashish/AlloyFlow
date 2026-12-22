"""Strict input validation and exact decimal formatting helpers."""

import re
import uuid
from datetime import date
from decimal import ROUND_DOWN, Decimal, InvalidOperation
from typing import Any

from rest_framework import status

from .errors import DomainError

REF_PATTERN = re.compile(r"^[A-Z0-9/._-]{1,48}$")
IDEMPOTENCY_KEY_PATTERN = re.compile(r"^[A-Za-z0-9_.:-]{1,128}$")
IF_MATCH_PATTERN = re.compile(r'^"([1-9][0-9]*)"$')
DECIMAL_LITERAL_PATTERN = re.compile(r"^-?[0-9]+(?:\.[0-9]+)?$")
DATE_PATTERN = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")

KG_QUANT = Decimal("0.001")
PCT_QUANT = Decimal("0.01")
MAX_KG = Decimal("999999999999.999")
MAX_PCT = Decimal("100.00")


def normalize_ref(value: Any, field_name: str = "reference") -> str:
    """Trim, uppercase, and validate an ASCII business reference (1-48 chars)."""
    if not isinstance(value, str):
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} must be a valid reference string.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter a valid reference (1-48 ASCII characters)."]},
        )
    normalized = value.strip().upper()
    if not REF_PATTERN.fullmatch(normalized):
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} must use 1-48 letters, digits, /, ., _, or -.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={
                field_name: ["Use 1-48 ASCII letters, digits, slash, dot, underscore, or hyphen."]
            },
        )
    return normalized


def _to_exact_decimal(value: Any, field_name: str) -> Decimal:
    if isinstance(value, bool) or isinstance(value, float):
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} must be a decimal string or integer, not a float or boolean.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter an exact decimal value as a string."]},
        )
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise DomainError(
                code="INVALID_FIELD",
                message=f"{field_name} must be finite.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={field_name: ["Enter a finite decimal number."]},
            )
        return value
    if isinstance(value, int):
        return Decimal(value)
    if isinstance(value, str):
        raw = value.strip()
        if not raw or not DECIMAL_LITERAL_PATTERN.fullmatch(raw):
            raise DomainError(
                code="INVALID_FIELD",
                message=f"{field_name} must be a valid decimal number.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={field_name: ["Enter a valid decimal number."]},
            )
        try:
            dec = Decimal(raw)
        except InvalidOperation as err:
            raise DomainError(
                code="INVALID_FIELD",
                message=f"{field_name} must be a valid decimal number.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={field_name: ["Enter a valid decimal number."]},
            ) from err
        if not dec.is_finite():
            raise DomainError(
                code="INVALID_FIELD",
                message=f"{field_name} must be finite.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={field_name: ["Enter a finite decimal number."]},
            )
        return dec
    raise DomainError(
        code="INVALID_FIELD",
        message=f"{field_name} must be a valid decimal number.",
        status_code=status.HTTP_400_BAD_REQUEST,
        field_errors={field_name: ["Enter a valid decimal number."]},
    )


def _decimal_scale(dec: Decimal) -> int:
    exp = dec.as_tuple().exponent
    if not isinstance(exp, int):
        return 999
    return max(0, -exp)


def parse_decimal_kg(
    value: Any,
    field_name: str,
    *,
    allow_zero: bool = False,
) -> Decimal:
    """Parse an exact kg mass with at most 3 fractional places."""
    dec = _to_exact_decimal(value, field_name)
    if _decimal_scale(dec) > 3:
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} allows at most 3 decimal places.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Use at most 3 decimal places for kilograms."]},
        )
    if allow_zero:
        if dec < 0:
            raise DomainError(
                code="INVALID_FIELD",
                message=f"{field_name} cannot be negative.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={field_name: ["Enter a non-negative weight in kg."]},
            )
    elif dec <= 0:
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} must be greater than zero.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter a positive weight in kg."]},
        )
    if dec > MAX_KG:
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} exceeds maximum allowed weight.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Value exceeds supported range."]},
        )
    return dec.quantize(KG_QUANT)


def parse_decimal_pct(value: Any, field_name: str = "tolerance_pct") -> Decimal:
    """Parse a tolerance percentage in [0.00, 100.00] with at most 2 decimal places."""
    dec = _to_exact_decimal(value, field_name)
    if _decimal_scale(dec) > 2:
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} allows at most 2 decimal places.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Use at most 2 decimal places for percentage."]},
        )
    if dec < 0 or dec > MAX_PCT:
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} must be between 0.00 and 100.00.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter a percentage between 0.00 and 100.00."]},
        )
    return dec.quantize(PCT_QUANT)


def fmt_kg(value: Decimal) -> str:
    """Format Decimal kg with exactly 3 fractional places, avoiding -0.000."""
    q = value.quantize(KG_QUANT, rounding=ROUND_DOWN)
    if q == 0:
        return "0.000"
    return f"{q:.3f}"


def fmt_pct(value: Decimal) -> str:
    """Format Decimal percentage with exactly 2 fractional places."""
    q = value.quantize(PCT_QUANT, rounding=ROUND_DOWN)
    if q == 0:
        return "0.00"
    return f"{q:.2f}"


def fmt_kg_display(value: Decimal) -> str:
    """Format Decimal kg with thousands separators for human blocker messages."""
    q = value.quantize(KG_QUANT, rounding=ROUND_DOWN)
    if q == 0:
        return "0.000"
    return f"{q:,.3f}"


def validate_plain_note(
    value: Any,
    field_name: str = "note",
    *,
    required: bool = False,
    max_length: int = 500,
) -> str:
    """Validate a plain text note (<= max_length chars, no control chars except newline/tab)."""
    if value is None:
        if required:
            raise DomainError(
                code="INVALID_FIELD",
                message=f"{field_name} is required.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={field_name: ["This field is required."]},
            )
        return ""
    if not isinstance(value, str):
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} must be plain text.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter plain text."]},
        )
    for ch in value:
        code = ord(ch)
        if (code < 32 and ch not in ("\n", "\t", "\r")) or code == 127:
            raise DomainError(
                code="INVALID_FIELD",
                message=f"{field_name} contains unsupported control characters.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={field_name: ["Remove unsupported control characters."]},
            )
    cleaned = value.strip()
    if required and not cleaned:
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} is required.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Provide a brief explanation."]},
        )
    if len(cleaned) > max_length:
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} cannot exceed {max_length} characters.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: [f"Must be {max_length} characters or fewer."]},
        )
    return cleaned


def parse_idempotency_key(request: Any) -> str:
    """Require and validate the Idempotency-Key HTTP header."""
    raw = request.headers.get("Idempotency-Key")
    if raw is None or not raw.strip():
        raise DomainError(
            code="MISSING_KEY",
            message="Idempotency-Key header is required.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    key = raw.strip()
    if not IDEMPOTENCY_KEY_PATTERN.fullmatch(key):
        raise DomainError(
            code="INVALID_FIELD",
            message="Idempotency-Key format is invalid.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={
                "Idempotency-Key": ["Use 1-128 characters from letters, digits, _, ., :, or -."]
            },
        )
    return key


def parse_if_match(request: Any) -> int:
    """Require and strictly parse a quoted positive integer If-Match header."""
    raw = request.headers.get("If-Match")
    if raw is None or not raw.strip():
        raise DomainError(
            code="MISSING_IF_MATCH",
            message="If-Match header with the current order version is required.",
            status_code=status.HTTP_428_PRECONDITION_REQUIRED,
        )
    match = IF_MATCH_PATTERN.fullmatch(raw.strip())
    if match is None:
        raise DomainError(
            code="INVALID_FIELD",
            message='If-Match must be a quoted positive integer (e.g. "1").',
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={"If-Match": ['Expected a quoted positive integer like "1".']},
        )
    return int(match.group(1))


def parse_iso_date(value: Any, field_name: str = "due_date") -> date:
    """Parse strict ISO YYYY-MM-DD calendar date."""
    if not isinstance(value, str) or not DATE_PATTERN.fullmatch(value.strip()):
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} must be an ISO date (YYYY-MM-DD).",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Use YYYY-MM-DD format."]},
        )
    try:
        return date.fromisoformat(value.strip())
    except ValueError as err:
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} is not a valid calendar date.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter a valid calendar date."]},
        ) from err


def parse_uuid(value: Any, field_name: str) -> uuid.UUID:
    """Parse a UUID string or raise 400 INVALID_FIELD."""
    if not isinstance(value, str):
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} must be a valid UUID.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter a valid identifier."]},
        )
    try:
        return uuid.UUID(value.strip())
    except ValueError as err:
        raise DomainError(
            code="INVALID_FIELD",
            message=f"{field_name} must be a valid UUID.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors={field_name: ["Enter a valid identifier."]},
        ) from err


def reject_unknown_fields(data: Any, allowed_fields: set[str] | frozenset[str]) -> dict[str, Any]:
    """Ensure payload is a JSON object containing only allowed keys."""
    if not isinstance(data, dict):
        raise DomainError(
            code="INVALID_FIELD",
            message="Request body must be a JSON object.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    unknown = sorted(set(data.keys()) - set(allowed_fields))
    if unknown:
        field_errors = {key: ["Unknown field is not allowed."] for key in unknown}
        raise DomainError(
            code="INVALID_FIELD",
            message="Request contains unsupported fields.",
            status_code=status.HTTP_400_BAD_REQUEST,
            field_errors=field_errors,
        )
    return data


def parse_bool_query(raw: str | None, field_name: str) -> bool | None:
    """Parse optional boolean query parameter ('true'/'false')."""
    if raw is None or raw == "":
        return None
    low = raw.strip().lower()
    if low == "true":
        return True
    if low == "false":
        return False
    raise DomainError(
        code="INVALID_FIELD",
        message=f"{field_name} query parameter must be true or false.",
        status_code=status.HTTP_400_BAD_REQUEST,
        field_errors={field_name: ["Use 'true' or 'false'."]},
    )
