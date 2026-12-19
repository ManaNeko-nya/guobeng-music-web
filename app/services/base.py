"""请求上下文：所有后端调用的唯一入口。

令牌管理、过期刷新、401 重试只在这里实现一次，
各业务服务直接调用 ctx.call / ctx.json 即可。
"""

from __future__ import annotations

import logging
import time
from typing import Any

from ..client import BackendClient, BackendResponse
from ..errors import ApiProblem
from ..sessions import Session, SessionStore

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
    """一次请求的上下文。"""

    def __init__(
        self,
        backend: BackendClient,
        store: SessionStore,
        *,
        session: Session | None = None,
        client_ip: str = "",
        user_agent: str = "",
    ) -> None:
        self.backend = backend
        self.store = store
        self.session = session
        self.client_ip = client_ip
        self.user_agent = user_agent

    # --------------------------- 会话令牌 ---------------------------

    def _refresh(self, session: Session, *, force: bool = False) -> bool:
        """刷新令牌；同一个会话串行执行，避免轮换时互相作废。"""
        captured = session.refresh_token
        with session.lock:
            if not force and session.access_expires_at > time.time():
                return True
            if session.refresh_token != captured:
                # 别的线程刚轮换过令牌，直接用新的即可。
                return True
            try:
                response = self.backend.request(
                    "POST",
                    "/auth/refresh",
                    json_body={"refresh_token": session.refresh_token},
                    client_ip=self.client_ip,
                    user_agent=self.user_agent,
                )
            except Exception as exc:  # noqa: BLE001 - 刷新失败按未登录处理
                log.warning("刷新令牌失败：%s", exc)
                return False
            data = response.payload.get("data") or {}
            if response.status == 200 and response.payload.get("code") == 0:
                if data.get("access_token") and data.get("refresh_token"):
                    self.store.update_tokens(session, data)
                    return True
            log.warning("刷新令牌被拒：%s", response.payload.get("message"))
            return False

    def fresh_token(self) -> str | None:
        """当前可用的 access token；过期时先刷新一次。"""
        session = self.session
        if session is None:
            return None
        if session.access_expires_at <= time.time():
            self._refresh(session)
        return session.access_token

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
        """带令牌调用后端；令牌过期自动刷新，401 再试一次。"""
        use_token = token
        if use_token is None and auth and self.session is not None:
            use_token = self.session.access_token
            if self.session.access_expires_at <= time.time():
                self._refresh(self.session)
                use_token = self.session.access_token

        response = self.backend.request(
            method,
            path,
            token=use_token,
            client_ip=self.client_ip,
            user_agent=self.user_agent,
            **kwargs,
        )

        if response.status == 401 and auth and self.session is not None:
            if self._refresh(self.session, force=True):
                response = self.backend.request(
                    method,
                    path,
                    token=self.session.access_token,
                    client_ip=self.client_ip,
                    user_agent=self.user_agent,
                    **kwargs,
                )
            if response.status == 401:
                self.store.delete(self.session.sid)

        return response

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
