"""账号相关接口。"""

from __future__ import annotations

from flask import Blueprint

from ..services import accounts
from .helpers import attach_cookie, body, clear_cookie, ctx, ok, require_session

bp = Blueprint("accounts", __name__)


@bp.post("/api/auth/login")
def login():
    payload = body()
    result = accounts.login(ctx(), payload.get("account"), payload.get("password"))
    response = ok(
        {"user": result["user"], "expires_in": result["expires_in"], "csrf": result["csrf"]}
    )
    attach_cookie(response, result["session"])
    return response


@bp.post("/api/auth/register")
def register():
    payload = body()
    result = accounts.register(
        ctx(),
        payload.get("username"),
        payload.get("password"),
        payload.get("nickname") or "",
    )
    response = ok(
        {"user": result["user"], "expires_in": result["expires_in"], "csrf": result["csrf"]}
    )
    attach_cookie(response, result["session"])
    return response


@bp.post("/api/auth/logout")
def logout():
    require_session()
    result = accounts.logout(ctx(), bool(body().get("all")))
    response = ok(result)
    clear_cookie(response)
    return response


@bp.get("/api/auth/session")
def session_info():
    session = require_session()
    user = accounts.current_user(ctx())
    return ok({"user": user, "csrf": session.csrf, "last_login_at": user.get("last_login_at")})


@bp.patch("/api/auth/profile")
def update_profile():
    require_session()
    user = accounts.update_profile(ctx(), body())
    return ok(user)


@bp.post("/api/auth/password")
def change_password():
    require_session()
    payload = body()
    result = accounts.change_password(
        ctx(), payload.get("old_password"), payload.get("new_password")
    )
    response = ok(result)
    clear_cookie(response)
    return response


@bp.get("/api/auth/users/<uuid>")
def public_profile(uuid: str):
    return ok(accounts.public_profile(ctx(), uuid))
