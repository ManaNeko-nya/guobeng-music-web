"""后端 HTTP 客户端：只用标准库 urllib / http.client。

依赖只有 Flask，不引入 requests / httpx。
普通 JSON 请求走 urllib；音频上传走 http.client 手工拼 multipart，
这样 1GB 文件不会整块读进内存。
"""

from __future__ import annotations

import http.client
import json
import logging
import os
import secrets
import socket
import ssl
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Iterable
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlparse
from urllib.request import (
    HTTPRedirectHandler,
    HTTPSHandler,
    ProxyHandler,
    Request,
    build_opener,
)

log = logging.getLogger("musicweb")

from .config import Config


class BackendUnavailable(Exception):
    """连不上后端（连接失败、超时、DNS 错误）。"""


@dataclass
class BackendResponse:
    status: int
    payload: dict
    headers: dict[str, str] = field(default_factory=dict)


@dataclass
class MediaStream:
    """一个尚未读完的上游媒体响应。"""

    status: int
    headers: dict[str, str]
    response: Any

    def close(self) -> None:
        try:
            self.response.close()
        except OSError:
            pass


class _NoRedirect(HTTPRedirectHandler):
    """不自动跟随重定向：3xx 按原样返回，由上层判断。"""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


# 忽略系统代理设置：后端通常在内网，env 里的 http_proxy 反而会让请求走错地方。

_CHUNK = 256 * 1024

# TLS 上下文缓存：后端换证书、或用户把 CA 装进系统之后，不必重启就能生效。
_CONTEXT_TTL = 300.0
_CONTEXT_CACHE: dict[tuple, tuple[float, ssl.SSLContext]] = {}


def _read_ca_file(path: str) -> str:
    """读取 CA 证书文件，PEM 与 DER 都认，返回 PEM 文本。"""
    data = Path(path).expanduser().read_bytes()
    text = data.decode("ascii", "ignore")
    if "-----BEGIN CERTIFICATE-----" in text:
        return text
    return ssl.DER_cert_to_PEM_cert(data)


def build_ssl_context(cfg: Config) -> ssl.SSLContext:
    """构造连后端用的 TLS 上下文。

    两处特别处理：

    1. Python 3.13 起 `create_default_context()` 默认打开 `VERIFY_X509_STRICT`，
       它要求叶证书带 Authority Key Identifier；自签 CA 签出来的证书通常没有这个
       扩展，于是整条链会被判成 "Missing Authority Key Identifier"。这里只放宽这一项，
       签名链验证与主机名校验照旧。
    2. `backend_ca_file` 指定的 CA 会额外加载，方便后端换用新的自签 CA。
    """
    key = (cfg.backend_verify_ssl, cfg.backend_ca_file)
    cached = _CONTEXT_CACHE.get(key)
    now = time.time()
    if cached and now - cached[0] < _CONTEXT_TTL:
        return cached[1]

    if not cfg.backend_verify_ssl:
        log.warning(
            "已按配置关闭后端证书校验（backend_verify_ssl=false），仅建议用于自有内网后端"
        )
        context = ssl._create_unverified_context()
    else:
        context = ssl.create_default_context()
        strict = getattr(ssl, "VERIFY_X509_STRICT", 0)
        if strict:
            context.verify_flags &= ~strict
        if cfg.backend_ca_file:
            try:
                context.load_verify_locations(cadata=_read_ca_file(cfg.backend_ca_file))
                log.info("已加载后端 CA 文件：%s", cfg.backend_ca_file)
            except (OSError, ssl.SSLError) as exc:
                log.error("加载 backend_ca_file 失败：%s", exc)

    _CONTEXT_CACHE[key] = (now, context)
    return context


def _sanitize_filename(name: str) -> str:
    base = os.path.basename(name or "").strip() or "upload.bin"
    cleaned = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in base)
    return cleaned.strip("._") or "upload.bin"


class BackendClient:
    def __init__(self, cfg: Config) -> None:
        self.cfg = cfg
        self._context: ssl.SSLContext | None = None
        self._opener = None

    def _get_opener(self):
        """取用时刷新 TLS 上下文：后端换证书或新装 CA 后无需重启服务。"""
        context = build_ssl_context(self.cfg)
        if context is not self._context or self._opener is None:
            self._context = context
            self._opener = build_opener(
                ProxyHandler({}),
                _NoRedirect(),
                HTTPSHandler(context=context),
            )
        return self._opener

    # ------------------------------ JSON ------------------------------

    def request(
        self,
        method: str,
        path: str,
        *,
        token: str | None = None,
        json_body: Any = None,
        content: bytes | None = None,
        content_type: str | None = None,
        query: str | dict | None = None,
        client_ip: str | None = None,
        user_agent: str | None = None,
        timeout: float | None = None,
    ) -> BackendResponse:
        headers = self._headers(
            token=token,
            client_ip=client_ip,
            user_agent=user_agent,
            content_type=content_type,
        )
        data = content
        if data is None and json_body is not None:
            data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json"

        url = self.cfg.api_url(path)
        if query:
            url = f"{url}?{self._query(query)}"

        request = Request(url, data=data, headers=headers, method=method.upper())
        return self._send(request, timeout if timeout is not None else self.cfg.request_timeout_sec)

    def health(self, *, token: str | None = None, client_ip: str | None = None) -> BackendResponse:
        headers = self._headers(token=token, client_ip=client_ip)
        request = Request(self.cfg.root_url("/health"), headers=headers, method="GET")
        return self._send(request, 6.0)

    def _headers(
        self,
        *,
        token: str | None = None,
        client_ip: str | None = None,
        user_agent: str | None = None,
        content_type: str | None = None,
    ) -> dict[str, str]:
        headers = {"Accept": "application/json", "X-API-Version": "v1"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        if client_ip:
            # 后端按来源 IP 判定 root 是否本机。这里始终写真实直连地址，
            # 绝不透传浏览器带来的 X-Forwarded-For。
            headers["X-Forwarded-For"] = client_ip
        if user_agent:
            headers["User-Agent"] = user_agent[:255]
        if content_type:
            headers["Content-Type"] = content_type
        return headers

    @staticmethod
    def _query(query: str | dict) -> str:
        if isinstance(query, str):
            return query
        return urlencode({key: value for key, value in query.items() if value not in (None, "")})

    def _send(self, request: Request, timeout: float) -> BackendResponse:
        try:
            with self._get_opener().open(request, timeout=timeout) as response:
                body = response.read()
                return self._to_response(response.status, body, dict(response.headers))
        except HTTPError as exc:
            body = exc.read()
            return self._to_response(exc.code, body, dict(exc.headers or {}))
        except (URLError, socket.timeout, OSError) as exc:
            raise BackendUnavailable(str(exc)) from exc

    @staticmethod
    def _to_response(status: int, body: bytes, headers: dict[str, str]) -> BackendResponse:
        text = body.decode("utf-8", "replace")
        try:
            payload = json.loads(text) if text.strip() else {}
        except json.JSONDecodeError:
            payload = {
                "code": status if status >= 400 else 500,
                "message": text[:300] or "后端返回了非 JSON 响应",
                "data": None,
            }
        if not isinstance(payload, dict):
            payload = {"code": status, "message": "后端响应格式异常", "data": payload}
        return BackendResponse(status, payload, headers)

    # ------------------------------ 媒体 ------------------------------

    def open_media(
        self,
        relative_path: str,
        *,
        range_header: str | None = None,
        method: str = "GET",
        token: str | None = None,
        client_ip: str | None = None,
        query: dict[str, str] | None = None,
    ) -> MediaStream:
        headers = {}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        if client_ip:
            headers["X-Forwarded-For"] = client_ip
        if range_header:
            headers["Range"] = range_header
        url = self.cfg.root_url("/media/" + quote(relative_path, safe="/"))
        if query:
            url = f"{url}?{urlencode(query)}"
        request = Request(url, headers=headers, method=method.upper())
        try:
            response = self._get_opener().open(request, timeout=self.cfg.media_timeout_sec)
        except HTTPError as exc:
            body = exc.read()
            payload = self._to_response(exc.code, body, dict(exc.headers or {}))
            raise MediaError(payload.status, payload.payload, dict(exc.headers or {})) from exc
        except (URLError, socket.timeout, OSError) as exc:
            raise BackendUnavailable(str(exc)) from exc
        return MediaStream(response.status, dict(response.headers), response)

    # ------------------------------ 上传 ------------------------------

    def upload(
        self,
        path: str,
        *,
        token: str,
        fields: Iterable[tuple[str, str]],
        file_obj: Any,
        file_size: int,
        filename: str,
        content_type: str,
        client_ip: str,
        user_agent: str,
        extra_headers: dict[str, str] | None = None,
    ) -> BackendResponse:
        boundary = "----GuobengWeb" + secrets.token_hex(12)
        head_parts: list[bytes] = []
        for name, value in fields:
            head_parts.append(f"--{boundary}\r\n".encode("ascii"))
            head_parts.append(
                f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("ascii")
            )
            head_parts.append(str(value).encode("utf-8"))
            head_parts.append(b"\r\n")

        ascii_name = _sanitize_filename(filename)
        encoded_name = quote(filename or ascii_name, safe="")
        head_parts.append(f"--{boundary}\r\n".encode("ascii"))
        head_parts.append(
            (
                'Content-Disposition: form-data; name="file"; '
                f'filename="{ascii_name}"; filename*=UTF-8\'\'{encoded_name}\r\n'
            ).encode("ascii", "ignore")
        )
        head_parts.append(
            f"Content-Type: {content_type or 'application/octet-stream'}\r\n\r\n".encode("ascii")
        )
        head = b"".join(head_parts)
        tail = f"\r\n--{boundary}--\r\n".encode("ascii")
        total = len(head) + file_size + len(tail)

        parsed = urlparse(self.cfg.api_url(path))
        target = parsed.path or "/"
        if parsed.query:
            target = f"{target}?{parsed.query}"

        timeout = max(self.cfg.media_timeout_sec, 300.0)
        if parsed.scheme == "https":
            conn: http.client.HTTPConnection = http.client.HTTPSConnection(
                parsed.hostname,
                parsed.port or 443,
                timeout=timeout,
                context=build_ssl_context(self.cfg),
            )
        else:
            conn = http.client.HTTPConnection(
                parsed.hostname,
                parsed.port or 80,
                timeout=timeout,
            )

        try:
            conn.putrequest("POST", target, skip_accept_encoding=True)
            conn.putheader("Accept", "application/json")
            conn.putheader("Authorization", f"Bearer {token}")
            conn.putheader("Content-Type", f"multipart/form-data; boundary={boundary}")
            conn.putheader("Content-Length", str(total))
            conn.putheader("X-Forwarded-For", client_ip)
            conn.putheader("X-API-Version", "v1")
            if user_agent:
                conn.putheader("User-Agent", user_agent[:255])
            for name, value in (extra_headers or {}).items():
                conn.putheader(name, value)
            conn.endheaders()
            conn.send(head)
            while True:
                chunk = file_obj.read(_CHUNK)
                if not chunk:
                    break
                conn.send(chunk)
            conn.send(tail)
            raw = conn.getresponse()
            body = raw.read()
            status = raw.status
            response_headers = dict(raw.headers.items())
        except (OSError, http.client.HTTPException) as exc:
            raise BackendUnavailable(str(exc)) from exc
        finally:
            conn.close()

        return self._to_response(status, body, response_headers)


class MediaError(Exception):
    """媒体接口返回了错误状态。"""

    def __init__(self, status: int, payload: dict, headers: dict | None = None) -> None:
        super().__init__(payload.get("message") or f"HTTP {status}")
        self.status = status
        self.payload = payload
        self.headers = headers or {}
