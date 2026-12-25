"""统一错误信封：与后端 0.2.15 一致，失败响应带稳定 error 码与 request_id。"""

from __future__ import annotations

from typing import Any
from uuid import uuid4

# 后端 docs/api/16-错误码字典.md 的默认错误码。
DEFAULT_ERROR_CODES: dict[int, str] = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    406: "not_acceptable",
    409: "conflict",
    416: "range_not_satisfiable",
    422: "validation_error",
    429: "rate_limited",
    500: "internal_error",
    502: "upstream_error",
    503: "service_unavailable",
    504: "request_timeout",
    507: "insufficient_storage",
}


def default_error_code(status: int) -> str:
    return DEFAULT_ERROR_CODES.get(int(status), "error")


class ApiProblem(Exception):
    """业务错误：会被转成同后端一致的 JSON 信封。"""

    def __init__(
        self,
        status: int,
        message: str,
        data: Any = None,
        headers: dict[str, str] | None = None,
        *,
        error: str | None = None,
        request_id: str | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.message = message
        self.data = data
        # Retry-After / Content-Range 这类头要原样带给浏览器。
        self.headers = dict(headers or {})
        self.error = error or default_error_code(status)
        self.request_id = request_id


def envelope(data: Any = None, message: str = "ok") -> dict:
    return {"code": 0, "message": message, "data": data}


def failure(
    status: int,
    message: str,
    data: Any = None,
    *,
    error: str | None = None,
    request_id: str | None = None,
) -> dict:
    return {
        "code": status,
        "error": error or default_error_code(status),
        "message": message,
        "data": data,
        "request_id": request_id or uuid4().hex,
    }
