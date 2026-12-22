"""账号相关接口：令牌由浏览器保存，这里只做转发。"""

from __future__ import annotations

from flask import Blueprint

from ..services import accounts
from .helpers import body, ctx, ok, require_login

bp = Blueprint("accounts", __name__)


@bp.post("/api/auth/login")
def login():
    payload = body()
    result = accounts.login(ctx(), payload.get("account"), payload.get("password"))
    return ok({
        "user": result["user"],
        "tokens": result["tokens"],
        "expires_in": result["expires_in"],
    })


@bp.post("/api/auth/register")
def register():
    payload = body()
    result = accounts.register(
        ctx(),
        payload.get("username"),
        payload.get("password"),
        payload.get("nickname") or "",
    )
    return ok({
        "user": result["user"],
        "tokens": result["tokens"],
        "expires_in": result["expires_in"],
    })


@bp.post("/api/auth/refresh")
def refresh():
    """浏览器用保存的 refresh token 换新令牌；无需访问令牌。"""
    payload = body()
    return ok(accounts.refresh(ctx(), payload.get("refresh_token")))


@bp.post("/api/auth/logout")
def logout():
    require_login()
    payload = body()
    return ok(accounts.logout(ctx(), bool(payload.get("all")), payload.get("refresh_token")))


@bp.get("/api/auth/session")
def session_info():
    require_login()
    user = accounts.current_user(ctx())
    return ok({"user": user, "last_login_at": user.get("last_login_at")})


@bp.patch("/api/auth/profile")
def update_profile():
    require_login()
    return ok(accounts.update_profile(ctx(), body()))


@bp.post("/api/auth/password")
def change_password():
    require_login()
    payload = body()
    return ok(accounts.change_password(ctx(), payload.get("old_password"), payload.get("new_password")))


@bp.get("/api/auth/users/<uuid>")
def public_profile(uuid: str):
    return ok(accounts.public_profile(ctx(), uuid))


# ------------------------------ 账户管理（仅 root） ------------------------------

@bp.get("/api/admin/users")
def admin_list_users():
    require_login()
    from .helpers import query_params

    return ok(accounts.list_users(ctx(), query_params()))


@bp.patch("/api/admin/users/<uuid>")
def admin_update_user(uuid: str):
    require_login()
    return ok(accounts.update_user_role(ctx(), uuid, body().get("role")))


@bp.delete("/api/admin/users/<uuid>")
def admin_delete_user(uuid: str):
    require_login()
    return ok(accounts.delete_user(ctx(), uuid))
