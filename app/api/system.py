"""系统接口：启动信息与后端健康状态。"""

from __future__ import annotations

from flask import Blueprint

from ..client import BackendUnavailable
from ..config import APP_NAME, APP_VERSION
from ..errors import ApiProblem
from ..security import is_local_ip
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
    try:
        token = context.session.access_token if context.session else None
        health = context.backend.health(token=token, client_ip=context.client_ip)
        if health.status == 200 and health.payload.get("code") == 0:
            backend_ok = True
            health_data = health.payload.get("data") or {}
        elif health.status == 401:
            # 后端开启了游客门禁：进程是活的，但所有接口都要令牌。
            backend_ok = True
            gated = True
            backend_error = "后端已开启登录门禁，请先登录"
        else:
            backend_error = health.payload.get("message") or f"HTTP {health.status}"
    except BackendUnavailable as exc:
        backend_error = str(exc)

    me = None
    last_login = None
    if context.session is not None:
        try:
            me = context.json(
                "GET",
                "/users/me",
                timeout=context.backend.cfg.login_timeout_sec,
            )
            last_login = (me or {}).get("last_login_at")
        except ApiProblem as exc:
            if exc.status == 401:
                me = None
            else:
                raise

    return ok(
        {
            "session": (
                {"user": me, "csrf": context.session.csrf, "last_login_at": last_login}
                if context.session is not None and me is not None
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
                "session_ttl_hours": cfg.session_ttl_hours,
            },
            "limits": {"image_mb": 10, "audio_mb": cfg.max_upload_mb},
        }
    )


@bp.get("/api/health")
def health():
    """后端健康检查；登录后管理员可以看到版本与曲库规模。"""
    context = ctx()
    token = context.session.access_token if context.session else None
    response = context.backend.health(token=token, client_ip=context.client_ip)
    payload = response.payload
    body = payload.get("data") if isinstance(payload, dict) else None
    return ok(body)
