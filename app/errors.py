"""统一错误信封。

后端契约里所有 JSON 响应都是 {"code": 0, "message": "ok", "data": {}}，
前端服务沿用同一套结构，浏览器只需要认一种格式。
"""

from __future__ import annotations

from typing import Any


class ApiProblem(Exception):
    """业务错误：会被转成同后端一致的 JSON 信封。"""

    def __init__(
        self,
        status: int,
        message: str,
        data: Any = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.message = message
        self.data = data
        # Retry-After / Content-Range 这类头要原样带给浏览器。
        self.headers = dict(headers or {})


def envelope(data: Any = None, message: str = "ok") -> dict:
    return {"code": 0, "message": message, "data": data}


def failure(status: int, message: str, data: Any = None) -> dict:
    return {"code": status, "message": message, "data": data}
