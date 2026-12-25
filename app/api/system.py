"""系统接口：启动信息与后端健康状态。"""

from __future__ import annotations

from flask import Blueprint

from ..client import BackendUnavailable
from ..config import APP_NAME, APP_VERSION
from ..security import is_local_ip
from ..services.base import problem_from_response
from .helpers import ctx, ok

bp = Blueprint("system", __name__)


@bp.get("/api/bootstrap")
def bootstrap():
    """页面启动时拉一次：会话、权限、后端状态、限制。"""
    context = ctx()
    cfg = context.backend.cfg

    backend_ok = False
    gated = False
    health_data = None
    backend_error = None
    token = context.token
    try:
        health = context.backend.health(token=token, client_ip=context.client_ip)
        if health.status == 401 and token:
            # 0.2.15 起 /health 带无效或过期令牌返回 401：交给浏览器刷新令牌后重试。
            problem = problem_from_response(health, gate_message=False)
            if problem:
                raise problem
        if health.status == 200 and health.payload.get("code") == 0:
            backend_ok = True
            health_data = health.payload.get("data") or {}
        else:
            backend_error = health.payload.get("message") or f"HTTP {health.status}"
        # /health 始终免鉴权，门禁状态用公开列表探测（仅游客需要）。
        if backend_ok and not token:
            probe = context.call("GET", "/albums", auth=False, query={"page": 1, "page_size": 1})
            gated = probe.status == 401
    except BackendUnavailable as exc:
        backend_error = str(exc)

    me = None
    last_login = None
    if token:
        me = context.json(
            "GET",
            "/users/me",
            timeout=context.backend.cfg.login_timeout_sec,
        )
        last_login = (me or {}).get("last_login_at")

    return ok(
        {
            "session": (
                {"user": me, "last_login_at": last_login}
                if me is not None
                else None
            ),
            "client": {"ip": context.client_ip, "local": is_local_ip(context.client_ip)},
            "backend": {
                "url": cfg.backend_url,
                "ok": backend_ok,
                "gated": gated,
                "health": health_data,
                "error": backend_error,
            },
            "app": {
                "name": APP_NAME,
                "version": APP_VERSION,
                "max_upload_mb": cfg.max_upload_mb,
            },
            "limits": {"image_mb": 10, "audio_mb": cfg.max_upload_mb},
        }
    )


@bp.get("/api/health")
def health():
    """后端健康检查；携带管理员令牌时附带版本与曲库规模。"""
    context = ctx()
    response = context.backend.health(token=context.token, client_ip=context.client_ip)
    problem = problem_from_response(response, gate_message=False)
    if problem:
        raise problem
    payload = response.payload if isinstance(response.payload, dict) else {}
    return ok(payload.get("data"))
