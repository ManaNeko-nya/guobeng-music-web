"""账号：登录、注册、刷新、登出、资料、密码、公开主页。

令牌由浏览器保存；这里只做后端转发与参数校验，不落地任何会话。
"""

from __future__ import annotations

import json
import logging
from typing import Any

from ..errors import ApiProblem
from .base import Context

log = logging.getLogger("musicweb")

MAX_BIO = 2000


def _tokens_of(data: dict[str, Any]) -> dict[str, Any]:
    tokens = data.get("tokens") or {}
    if not tokens.get("access_token") or not tokens.get("refresh_token"):
        raise ApiProblem(502, "后端响应缺少令牌")
    return {
        "access_token": tokens["access_token"],
        "refresh_token": tokens["refresh_token"],
        "token_type": tokens.get("token_type") or "bearer",
        "expires_in": tokens.get("expires_in") or 1800,
        "refresh_expires_in": tokens.get("refresh_expires_in") or 604800,
    }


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
    tokens = _tokens_of(data)
    return {"user": data.get("user"), "tokens": tokens, "expires_in": tokens["expires_in"]}


def register(ctx: Context, username: str, password: str, nickname: str = "") -> dict[str, Any]:
    username = (username or "").strip()
    if not username or not password:
        raise ApiProblem(422, "请输入用户名和密码")
    payload: dict[str, Any] = {"username": username, "password": password}
    if nickname.strip():
        payload["nickname"] = nickname.strip()
    # 注册同样要写库+发令牌，给登录一样的时间预算。
    # 带 root 令牌时后端会绕过 allow_registration=false，因此透传当前令牌（有才带）。
    data = ctx.json(
        "POST",
        "/auth/register",
        auth=bool(ctx.token),
        json_body=payload,
        timeout=ctx.backend.cfg.login_timeout_sec,
    ) or {}
    tokens = _tokens_of(data)
    return {"user": data.get("user"), "tokens": tokens, "expires_in": tokens["expires_in"]}


def refresh(ctx: Context, refresh_token: str) -> dict[str, Any]:
    """用浏览器保存的 refresh token 换取新令牌（后端会轮换 refresh token）。"""
    token = str(refresh_token or "").strip()
    if not token:
        raise ApiProblem(401, "缺少刷新令牌，请重新登录")
    data = ctx.json(
        "POST",
        "/auth/refresh",
        auth=False,
        json_body={"refresh_token": token},
    ) or {}
    return _tokens_of({"tokens": data})


def logout(ctx: Context, all_devices: bool, refresh_token: str | None) -> dict[str, Any]:
    """退出登录；后端不可达时也要让浏览器清掉本地令牌。"""
    revoked = 0
    backend_error: str | None = None
    try:
        if all_devices:
            response = ctx.call("POST", "/auth/logout-all")
        else:
            body: dict[str, Any] = {}
            if refresh_token:
                body["refresh_token"] = refresh_token
            response = ctx.call("POST", "/auth/logout", json_body=body)
        if response.status == 200 and response.payload.get("code") == 0:
            revoked = (response.payload.get("data") or {}).get("revoked", 0)
        elif response.status != 401:
            backend_error = response.payload.get("message")
    except Exception as exc:  # noqa: BLE001 - 后端不可达也要本地退出
        backend_error = str(exc)
        log.warning("登出时后端不可达，仍清除浏览器令牌：%s", exc)
    return {"logged_out": True, "revoked": revoked, "backend_error": backend_error}


def current_user(ctx: Context) -> dict[str, Any]:
    return ctx.json("GET", "/users/me") or {}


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
    return ctx.json("PATCH", "/users/me", content=_json(body), content_type="application/json") or {}


def change_password(ctx: Context, old_password: str, new_password: str) -> dict[str, Any]:
    if not old_password or not new_password:
        raise ApiProblem(422, "请填写原密码与新密码")
    result = ctx.json(
        "POST",
        "/users/me/password",
        json_body={"old_password": old_password, "new_password": new_password},
    ) or {}
    # 后端会吊销该用户全部 refresh token，浏览器需清掉本地令牌重新登录。
    return {"changed": bool(result.get("changed", True)), "logged_out": True}


def public_profile(ctx: Context, uuid: str) -> dict[str, Any]:
    return ctx.json("GET", f"/users/{uuid}") or {}


# ------------------------------ 账户管理（仅 root） ------------------------------

def list_users(ctx: Context, params: dict[str, Any]) -> dict[str, Any]:
    """分页列出账户；q 按用户名/昵称模糊查询，支持 cursor 游标（后端校验 root 权限）。"""
    query: dict[str, Any] = {}
    for key in ("page", "page_size", "cursor", "q"):
        value = params.get(key)
        if value not in (None, ""):
            query[key] = value
    data = ctx.json("GET", "/users", query=query or None) or {}
    items = [item for item in (data.get("items") or []) if isinstance(item, dict)]
    return {
        "items": items,
        "total": int(data.get("total") or len(items)),
        "page": int(data.get("page") or 1),
        "page_size": int(data.get("page_size") or len(items) or 20),
        "total_pages": int(data.get("total_pages") or 1),
        "next_cursor": data.get("next_cursor") or None,
    }


def update_user_role(ctx: Context, uuid: str, role: Any) -> dict[str, Any]:
    value = str(role or "").strip()
    if value not in ("user", "admin"):
        raise ApiProblem(422, "role 只能是 user 或 admin")
    return ctx.json("PATCH", f"/users/{uuid}", json_body={"role": value}) or {}


def delete_user(ctx: Context, uuid: str) -> dict[str, Any]:
    return ctx.json("DELETE", f"/users/{uuid}") or {"deleted": uuid}


def _json(payload: dict[str, Any]) -> bytes:
    return json.dumps(payload, ensure_ascii=False).encode("utf-8")
