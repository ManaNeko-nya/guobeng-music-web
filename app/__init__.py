"""Flask 应用装配。

前端服务不保存登录状态：令牌由浏览器持有，通过 Authorization 头透传给后端。
"""

from __future__ import annotations

import logging
from uuid import uuid4
from flask import Flask, g, jsonify, request, send_from_directory

from .client import BackendClient, BackendUnavailable
from .config import APP_NAME, APP_VERSION, Config
from .errors import ApiProblem, failure
from .security import resolve_client_ip
from .services.base import Context

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
JSON_LIMIT = 4 * 1024 * 1024

log = logging.getLogger("musicweb")


def _request_id() -> str:
    """本次前端服务请求的排障标识，与错误体 request_id 一致。"""
    rid = getattr(g, "request_id", None)
    if not rid:
        rid = uuid4().hex
        g.request_id = rid
    return rid


def _fail(status: int, message: str, data=None, *, error: str | None = None,
          request_id: str | None = None):
    """构造带 error / request_id 的失败响应。"""
    rid = request_id or _request_id()
    response = jsonify(failure(status, message, data, error=error, request_id=rid))
    response.status_code = status
    response.headers["X-Request-ID"] = rid
    return response


def create_app(cfg: Config) -> Flask:
    app = Flask(__name__, static_folder="static", static_url_path="/static")
    app.config["MAX_CONTENT_LENGTH"] = cfg.max_upload_bytes + 16 * 1024 * 1024
    app.config["JSON_SORT_KEYS"] = False

    backend = BackendClient(cfg)

    app.extensions["musicweb"] = {
        "cfg": cfg,
        "backend": backend,
    }

    # --------------------------- 请求上下文 ---------------------------

    def current_token() -> str | None:
        """浏览器放在 Authorization: Bearer <token> 里的访问令牌。"""
        header = request.headers.get("authorization", "")
        if header.lower().startswith("bearer "):
            token = header[7:].strip()
            return token or None
        return None

    def client_ip() -> str:
        peer = request.remote_addr or "unknown"
        return resolve_client_ip(
            peer,
            request.headers.get("x-forwarded-for", ""),
            cfg.trusted_proxies,
        )

    def build_context() -> Context:
        return Context(
            backend,
            token=current_token(),
            client_ip=client_ip(),
            user_agent=request.headers.get("user-agent", ""),
        )

    app.extensions["musicweb"]["context"] = build_context

    # --------------------------- 请求钩子 ---------------------------

    @app.before_request
    def guard():
        g.request_id = uuid4().hex
        if request.method in SAFE_METHODS or not request.path.startswith("/api/"):
            return None
        origin = request.headers.get("origin")
        host = request.headers.get("host", "")
        if origin and host:
            from urllib.parse import urlparse

            if urlparse(origin).netloc.lower() != host.lower():
                return _fail(403, "拒绝跨站请求")
        if request.headers.get("x-requested-with") != "XMLHttpRequest":
            return _fail(403, "缺少 X-Requested-With 请求头")
        return None

    @app.after_request
    def security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("X-Frame-Options", "DENY")
        if request.path.startswith("/api/"):
            response.headers.setdefault("X-API-Version", "v1")
            response.headers.setdefault("X-Request-ID", _request_id())
        if request.path.startswith("/api/") and not request.path.startswith("/api/media/"):
            response.headers.setdefault("Cache-Control", "no-store")
        if not request.path.startswith("/static/"):
            response.headers.setdefault(
                "Content-Security-Policy",
                "default-src 'self'; "
                "img-src 'self' data: blob: http: https:; "
                "media-src 'self' blob: http: https:; "
                "style-src 'self' 'unsafe-inline'; "
                "script-src 'self'; "
                "connect-src 'self'; "
                "font-src 'self' data:; "
                "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
            )
        return response

    # --------------------------- 错误处理 ---------------------------

    @app.errorhandler(ApiProblem)
    def handle_problem(exc: ApiProblem):
        response = _fail(
            exc.status,
            exc.message,
            exc.data,
            error=exc.error,
            request_id=exc.request_id,
        )
        for key, value in (exc.headers or {}).items():
            response.headers[key] = value
        return response

    @app.errorhandler(BackendUnavailable)
    def handle_unavailable(exc: BackendUnavailable):
        log.error("后端不可达：%s", exc)
        detail = str(exc)
        # 超时和连不上要分开说：前者后端往往只是慢，登录可能已经在后端完成。
        if "timed out" in detail or "timeout" in detail.lower():
            message = f"后端 {cfg.backend_url} 响应超时，请稍后重试"
            error = "request_timeout"
            status = 504
        else:
            message = f"无法连接后端 {cfg.backend_url}，请确认服务已启动或修改 config.json"
            error = "service_unavailable"
            status = 503
        return _fail(
            status,
            message,
            {"backend_url": cfg.backend_url, "detail": detail[:300]},
            error=error,
        )

    @app.errorhandler(404)
    def handle_404(_exc):
        if request.path.startswith("/api/"):
            return _fail(404, "接口不存在")
        return send_from_directory(app.static_folder, "index.html")

    @app.errorhandler(405)
    def handle_405(_exc):
        return _fail(405, "请求方法不被允许")

    @app.errorhandler(Exception)
    def handle_error(exc: Exception):
        log.exception("未处理异常 %s %s", request.method, request.path)
        return _fail(500, "前端服务内部错误")

    # --------------------------- 页面 ---------------------------

    @app.get("/")
    @app.get("/<path:path>")
    def index(path: str = ""):
        if path.startswith("api/"):
            return _fail(404, "接口不存在")
        return send_from_directory(app.static_folder, "index.html")

    @app.get("/favicon.svg")
    def favicon():
        return send_from_directory(app.static_folder, "favicon.svg", mimetype="image/svg+xml")

    # --------------------------- 蓝图 ---------------------------

    from .api import register_blueprints

    register_blueprints(app)

    log.info("%s v%s 启动，后端 %s", APP_NAME, APP_VERSION, cfg.backend_url)
    return app
