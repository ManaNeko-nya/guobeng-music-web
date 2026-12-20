"""账号：登录、注册、资料、密码、公开主页。"""

from __future__ import annotations

import json
import logging
from typing import Any

from ..errors import ApiProblem
from .base import Context

log = logging.getLogger("musicweb")

MAX_BIO = 2000


def login(ctx: Context, account: str, password: str) -> dict[str, Any]:
    account = (account or "").strip()
    if not account or not password:
        raise ApiProblem(422, "请输入账号和密码")
    # 登录要验密码哈希，后端偶发几十秒；这里给单独的长时间预算，
    # 免得普通请求的 30 秒超时会把一次成功的登录判成失败。
    data = ctx.json(
        "POST",
        "/auth/login",
        auth=False,
        json_body={"account": account, "password": password},
        timeout=ctx.backend.cfg.login_timeout_sec,
    ) or {}
    tokens = data.get("tokens") or {}
    if not tokens.get("access_token") or not tokens.get("refresh_token"):
        raise ApiProblem(502, "后端登录响应缺少令牌")
    session = ctx.store.create(
        user=data.get("user") or {},
        tokens=tokens,
        ip=ctx.client_ip,
        user_agent=ctx.user_agent,
    )
    return {
        "user": data.get("user"),
        "expires_in": tokens.get("expires_in"),
        "csrf": session.csrf,
        "session": session,
    }


def register(ctx: Context, username: str, password: str, nickname: str = "") -> dict[str, Any]:
    username = (username or "").strip()
    if not username or not password:
        raise ApiProblem(422, "请输入用户名和密码")
    payload: dict[str, Any] = {"username": username, "password": password}
    if nickname.strip():
        payload["nickname"] = nickname.strip()
    # 注册同样要写库+发令牌，给登录一样的时间预算。
    data = ctx.json(
        "POST",
        "/auth/register",
        auth=False,
        json_body=payload,
        timeout=ctx.backend.cfg.login_timeout_sec,
    ) or {}
    tokens = data.get("tokens") or {}
    if not tokens.get("access_token") or not tokens.get("refresh_token"):
        raise ApiProblem(502, "后端注册响应缺少令牌")
    session = ctx.store.create(
        user=data.get("user") or {},
        tokens=tokens,
        ip=ctx.client_ip,
        user_agent=ctx.user_agent,
    )
    return {
        "user": data.get("user"),
        "expires_in": tokens.get("expires_in"),
        "csrf": session.csrf,
        "session": session,
    }


def logout(ctx: Context, all_devices: bool = False) -> dict[str, Any]:
    """退出登录；后端不可达时也要清掉本地会话。"""
    session = ctx.session
    if session is None:
        return {"logged_out": True, "revoked": 0, "backend_error": None}

    revoked = 0
    backend_error: str | None = None
    try:
        if all_devices:
            response = ctx.call("POST", "/auth/logout-all")
        else:
            response = ctx.call(
                "POST",
                "/auth/logout",
                json_body={"refresh_token": session.refresh_token},
            )
        if response.status == 200 and response.payload.get("code") == 0:
            revoked = (response.payload.get("data") or {}).get("revoked", 0)
        else:
            backend_error = response.payload.get("message")
    except Exception as exc:  # noqa: BLE001 - 后端不可达也要本地退出
        backend_error = str(exc)
        log.warning("登出时后端不可达，仍清除本地会话：%s", exc)

    ctx.store.delete(session.sid)
    return {"logged_out": True, "revoked": revoked, "backend_error": backend_error}


def current_user(ctx: Context) -> dict[str, Any]:
    user = ctx.json("GET", "/users/me") or {}
    if ctx.session is not None:
        ctx.session.user = user
    return user


def update_profile(ctx: Context, payload: dict[str, Any]) -> dict[str, Any]:
    body: dict[str, Any] = {}
    if "nickname" in payload:
        nickname = payload.get("nickname")
        body["nickname"] = None if nickname is None else str(nickname).strip()[:64]
    if "bio" in payload:
        bio = payload.get("bio")
        body["bio"] = None if bio is None else str(bio).strip()[:MAX_BIO]
    if "avatar_url" in payload:
        avatar = payload.get("avatar_url")
        body["avatar_url"] = None if avatar is None else str(avatar).strip()
    if not body:
        raise ApiProblem(422, "没有需要更新的字段")
    user = ctx.json("PATCH", "/users/me", content=_json(body), content_type="application/json") or {}
    if ctx.session is not None:
        ctx.session.user = user
    return user


def change_password(ctx: Context, old_password: str, new_password: str) -> dict[str, Any]:
    if not old_password or not new_password:
        raise ApiProblem(422, "请填写原密码与新密码")
    result = ctx.json(
        "POST",
        "/users/me/password",
        json_body={"old_password": old_password, "new_password": new_password},
    ) or {}
    # 后端会吊销该用户全部 refresh token，前端同步退出。
    if ctx.session is not None:
        ctx.store.delete(ctx.session.sid)
    return {"changed": bool(result.get("changed", True)), "logged_out": True}


def public_profile(ctx: Context, uuid: str) -> dict[str, Any]:
    return ctx.json("GET", f"/users/{uuid}") or {}


def _json(payload: dict[str, Any]) -> bytes:
    return json.dumps(payload, ensure_ascii=False).encode("utf-8")
