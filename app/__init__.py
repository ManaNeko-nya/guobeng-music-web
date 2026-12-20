"""Flask 应用装配。

浏览器只与这个进程通信；访问令牌留在服务端，不写进任何前端存储。
"""

from __future__ import annotations

import logging
import os
from flask import Flask, jsonify, request, send_from_directory

from .client import BackendClient, BackendUnavailable
from .config import APP_NAME, APP_VERSION, Config
from .errors import ApiProblem, failure
from .security import resolve_client_ip, sign, verify
from .services.base import Context
from .sessions import Session, SessionStore

COOKIE_NAME = "mw_session"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
JSON_LIMIT = 4 * 1024 * 1024

log = logging.getLogger("musicweb")


def create_app(cfg: Config) -> Flask:
    app = Flask(__name__, static_folder="static", static_url_path="/static")
    app.config["MAX_CONTENT_LENGTH"] = cfg.max_upload_bytes + 16 * 1024 * 1024
    app.config["JSON_SORT_KEYS"] = False

    backend = BackendClient(cfg)
    store = SessionStore(cfg.session_ttl_seconds)
    secret = os.urandom(32)

    app.extensions["musicweb"] = {
        "cfg": cfg,
        "backend": backend,
        "store": store,
        "secret": secret,
    }

    # --------------------------- 请求上下文 ---------------------------

    def current_session() -> Session | None:
        raw = request.cookies.get(COOKIE_NAME)
        if not raw or "." not in raw:
            return None
        sid, signature = raw.rsplit(".", 1)
        if not sid or not verify(sid, signature, secret):
            return None
        return store.get(sid)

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
            store,
            session=current_session(),
            client_ip=client_ip(),
            user_agent=request.headers.get("user-agent", ""),
        )

    def require_session() -> Session:
        session = current_session()
        if session is None:
            raise ApiProblem(401, "请先登录")
        return session

    def attach_cookie(response, session: Session):
        secure = cfg.cookie_secure or request.is_secure
        response.set_cookie(
            COOKIE_NAME,
            f"{session.sid}.{sign(session.sid, secret)}",
            max_age=cfg.session_ttl_seconds,
            httponly=True,
            samesite="Lax",
            secure=secure,
            path="/",
        )
        return response

    def clear_cookie(response):
        response.delete_cookie(COOKIE_NAME, path="/")
        return response

    app.extensions["musicweb"]["context"] = build_context
    app.extensions["musicweb"]["require_session"] = require_session
    app.extensions["musicweb"]["attach_cookie"] = attach_cookie
    app.extensions["musicweb"]["clear_cookie"] = clear_cookie

    # --------------------------- 请求钩子 ---------------------------

    @app.before_request
    def guard():
        if request.method in SAFE_METHODS or not request.path.startswith("/api/"):
            return None
        origin = request.headers.get("origin")
        host = request.headers.get("host", "")
        if origin and host:
            from urllib.parse import urlparse

            if urlparse(origin).netloc.lower() != host.lower():
                return jsonify(failure(403, "拒绝跨站请求")), 403
        if request.headers.get("x-requested-with") != "XMLHttpRequest":
            return jsonify(failure(403, "缺少 X-Requested-With 请求头")), 403
        session = current_session()
        if session is not None:
            token = request.headers.get("x-csrf-token", "")
            if not token or token != session.csrf:
                return jsonify(failure(403, "页面状态已失效，请刷新后重试")), 403
        return None

    @app.after_request
    def security_headers(response):
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("X-Frame-Options", "DENY")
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
        response = jsonify(failure(exc.status, exc.message, exc.data))
        response.status_code = exc.status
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
        else:
            message = f"无法连接后端 {cfg.backend_url}，请确认服务已启动或修改 config.json"
        return (
            jsonify(
                failure(
                    503,
                    message,
                    {"backend_url": cfg.backend_url, "detail": detail[:300]},
                )
            ),
            503,
        )

    @app.errorhandler(404)
    def handle_404(_exc):
        if request.path.startswith("/api/"):
            return jsonify(failure(404, "接口不存在")), 404
        return send_from_directory(app.static_folder, "index.html")

    @app.errorhandler(405)
    def handle_405(_exc):
        return jsonify(failure(405, "请求方法不被允许")), 405

    @app.errorhandler(Exception)
    def handle_error(exc: Exception):
        log.exception("未处理异常 %s %s", request.method, request.path)
        return jsonify(failure(500, "前端服务内部错误")), 500

    # --------------------------- 页面 ---------------------------

    @app.get("/")
    @app.get("/<path:path>")
    def index(path: str = ""):
        if path.startswith("api/"):
            return jsonify(failure(404, "接口不存在")), 404
        return send_from_directory(app.static_folder, "index.html")

    @app.get("/favicon.svg")
    def favicon():
        return send_from_directory(app.static_folder, "favicon.svg", mimetype="image/svg+xml")

    # --------------------------- 蓝图 ---------------------------

    from .api import register_blueprints

    register_blueprints(app)

    log.info("%s v%s 启动，后端 %s", APP_NAME, APP_VERSION, cfg.backend_url)
    return app
