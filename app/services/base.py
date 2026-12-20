"""请求上下文：所有后端调用的唯一入口。

前端服务不保存登录状态：浏览器把令牌放在 Authorization 头里，
这里只负责原样透传给后端，并在失败时抛出统一的 ApiProblem。
"""

from __future__ import annotations

import logging
from typing import Any

from ..client import BackendClient, BackendResponse
from ..errors import ApiProblem

log = logging.getLogger("musicweb")

# 后端要求浏览器看到的响应头：429 的 Retry-After、416 的 Content-Range。
_PASSTHROUGH_HEADERS = ("retry-after", "content-range")


def _passthrough_headers(headers: dict[str, str]) -> dict[str, str]:
    result: dict[str, str] = {}
    for key in _PASSTHROUGH_HEADERS:
        value = headers.get(key)
        if value:
            result[key.title()] = value
    return result


class Context:
    """一次请求的上下文；token 来自浏览器的 Authorization 头。"""

    def __init__(
        self,
        backend: BackendClient,
        *,
        token: str | None = None,
        client_ip: str = "",
        user_agent: str = "",
    ) -> None:
        self.backend = backend
        self.token = token
        self.client_ip = client_ip
        self.user_agent = user_agent

    # --------------------------- 调用后端 ---------------------------

    def call(
        self,
        method: str,
        path: str,
        *,
        auth: bool = True,
        token: str | None = None,
        **kwargs: Any,
    ) -> BackendResponse:
        """带令牌调用后端；令牌过期刷新由浏览器负责。"""
        use_token = token if token is not None else (self.token if auth else None)
        return self.backend.request(
            method,
            path,
            token=use_token,
            client_ip=self.client_ip,
            user_agent=self.user_agent,
            **kwargs,
        )

    def json(self, method: str, path: str, *, auth: bool = True, **kwargs: Any) -> Any:
        """调用后端并在失败时抛出 ApiProblem，成功时返回 data。"""
        response = self.call(method, path, auth=auth, **kwargs)
        if response.status >= 400 or response.payload.get("code") not in (0, None):
            code = response.payload.get("code")
            status = response.status if response.status >= 400 else int(code or 400)
            message = response.payload.get("message") or f"后端返回 HTTP {response.status}"
            if status == 401 and "登录" not in message and "login" not in message.lower():
                # 后端开启了游客门禁：未带令牌时所有接口都回 401。
                message = "后端要求登录后才能访问，请先登录"
            raise ApiProblem(
                status,
                message,
                response.payload.get("data"),
                _passthrough_headers(response.headers),
            )
        return response.payload.get("data")

    def forward(self, method: str, path: str, **kwargs: Any) -> BackendResponse:
        """原样透传后端响应（状态码与信封都不改）。"""
        return self.call(method, path, **kwargs)
