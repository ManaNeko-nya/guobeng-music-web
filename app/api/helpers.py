"""蓝图共用的几个小工具：上下文、会话、响应信封。"""

from __future__ import annotations

from typing import Any

from flask import current_app, jsonify

from ..errors import envelope, failure
from ..services.base import Context


def ctx() -> Context:
    """当前请求的上下文（会话、客户端地址、后端客户端）。"""
    return current_app.extensions["musicweb"]["context"]()


def require_login():
    """要求请求带有浏览器保存的访问令牌，否则抛出 401。"""
    from ..errors import ApiProblem

    token = ctx().token
    if not token:
        raise ApiProblem(401, "请先登录")
    return token


def ok(data: Any = None, status: int = 200):
    """与后端一致的统一响应信封。"""
    response = jsonify(envelope(data))
    response.status_code = status
    return response


def fail(status: int, message: str, data: Any = None):
    from flask import g

    rid = getattr(g, "request_id", None)
    response = jsonify(failure(status, message, data, request_id=rid))
    response.status_code = status
    if rid:
        response.headers["X-Request-ID"] = rid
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
