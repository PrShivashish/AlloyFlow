"""Bounded page-number pagination matching the frozen API contract."""

from typing import Any

from django.core.paginator import EmptyPage, Paginator
from django.db.models import QuerySet
from rest_framework import status

from .errors import DomainError

DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 100


def parse_pagination_params(request: Any) -> tuple[int, int]:
    """Strictly parse page and page_size query parameters."""
    raw_page = request.query_params.get("page")
    raw_page_size = request.query_params.get("page_size")

    page = 1
    if raw_page is not None and raw_page != "":
        try:
            page = int(raw_page)
        except ValueError as err:
            raise DomainError(
                code="INVALID_FIELD",
                message="page must be a positive integer.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={"page": ["Enter a positive integer."]},
            ) from err
        if page < 1:
            raise DomainError(
                code="INVALID_FIELD",
                message="page must be at least 1.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={"page": ["Enter a positive integer."]},
            )

    page_size = DEFAULT_PAGE_SIZE
    if raw_page_size is not None and raw_page_size != "":
        try:
            page_size = int(raw_page_size)
        except ValueError as err:
            raise DomainError(
                code="INVALID_FIELD",
                message="page_size must be an integer between 1 and 100.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={"page_size": ["Enter an integer between 1 and 100."]},
            ) from err
        if page_size < 1 or page_size > MAX_PAGE_SIZE:
            raise DomainError(
                code="INVALID_FIELD",
                message=f"page_size must be between 1 and {MAX_PAGE_SIZE}.",
                status_code=status.HTTP_400_BAD_REQUEST,
                field_errors={"page_size": [f"Enter an integer between 1 and {MAX_PAGE_SIZE}."]},
            )

    return page, page_size


def paginate_queryset(
    queryset: QuerySet[Any],
    request: Any,
) -> tuple[list[Any], dict[str, int]]:
    """Paginate a queryset and return (page_items, metadata)."""
    page_num, page_size = parse_pagination_params(request)
    paginator = Paginator(queryset, page_size)
    count = paginator.count
    if count == 0:
        return [], {"count": 0, "page": page_num, "page_size": page_size}
    try:
        page_obj = paginator.page(page_num)
        items = list(page_obj.object_list)
    except EmptyPage:
        items = []
    return items, {"count": count, "page": page_num, "page_size": page_size}


def paginated_response_dict(results: list[dict[str, Any]], meta: dict[str, int]) -> dict[str, Any]:
    """Build standard {count, page, page_size, results} response body."""
    return {
        "count": meta["count"],
        "page": meta["page"],
        "page_size": meta["page_size"],
        "results": results,
    }
