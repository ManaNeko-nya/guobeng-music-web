"""蓝图共用的几个小工具：上下文、会话、响应信封。"""

from __future__ import annotations

from typing import Any

from flask import current_app, jsonify

from ..errors import envelope, failure
from ..services.base import Context


def ctx() -> Context:
    """当前请求的上下文（会话、客户端地址、后端客户端）。"""
    return current_app.extensions["musicweb"]["context"]()


def require_session():
    """要求已登录，否则抛出 401。"""
    return current_app.extensions["musicweb"]["require_session"]()


def require_login():
    """要求存在会话，否则抛出 401。所有需要登录的接口统一走这里。"""
    from ..errors import ApiProblem

    session = ctx().session
    if session is None:
        raise ApiProblem(401, "请先登录")
    return session


def attach_cookie(response, session):
    return current_app.extensions["musicweb"]["attach_cookie"](response, session)


def clear_cookie(response):
    return current_app.extensions["musicweb"]["clear_cookie"](response)


def ok(data: Any = None, status: int = 200):
    """与后端一致的统一响应信封。"""
    response = jsonify(envelope(data))
    response.status_code = status
    return response


def fail(status: int, message: str, data: Any = None):
    response = jsonify(failure(status, message, data))
    response.status_code = status
    return response


def body() -> dict:
    """读取并校验 JSON 请求体。"""
    from flask import request

    payload = request.get_json(silent=True)
    if payload is None:
        return {}
    if not isinstance(payload, dict):
        from ..errors import ApiProblem

        raise ApiProblem(400, "请求体必须是 JSON 对象")
    return payload


def query_params() -> dict:
    """把查询参数整理成后端能直接用的字典。"""
    from flask import request

    result: dict[str, Any] = {}
    for key, value in request.args.items():
        text = value.strip()
        if text == "":
            continue
        result[key] = text
    return result
