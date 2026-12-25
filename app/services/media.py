"""媒体：封面、头像、音频的转发与签名链接。

后端开启 allow_guest=false 后，媒体需要 Bearer 令牌或 exp/sig 签名链接；
这里统一带上会话令牌，两种模式下都能取到文件。
"""

from __future__ import annotations

from typing import Any

from ..client import BackendUnavailable, MediaError
from ..errors import ApiProblem
from .base import Context

FORWARD_HEADERS = (
    "content-type",
    "content-length",
    "content-range",
    "accept-ranges",
    "etag",
    "last-modified",
)


def safe_relative_path(raw: str) -> str:
    """只允许 /media/ 下的相对路径，拒绝 .. 与分隔符穿越。"""
    relative = (raw or "").strip().strip("/")
    if not relative:
        raise ApiProblem(404, "文件不存在")
    segments = relative.split("/")
    if any(segment in ("", ".", "..") for segment in segments):
        raise ApiProblem(404, "文件不存在")
    if "\\" in relative or "\r" in relative or "\n" in relative:
        raise ApiProblem(404, "文件不存在")
    return relative


def open_stream(
    ctx: Context,
    relative_path: str,
    *,
    range_header: str | None,
    method: str,
    query: dict[str, str] | None = None,
):
    """向后端发起媒体请求，返回带状态码与响应头的流。"""
    try:
        return ctx.backend.open_media(
            relative_path,
            range_header=range_header,
            method=method,
            token=ctx.token,
            client_ip=ctx.client_ip,
            query=query,
        )
    except MediaError as exc:
        lowered = {str(key).lower(): value for key, value in (exc.headers or {}).items()}
        headers: dict[str, str] = {}
        if lowered.get("content-range"):
            headers["Content-Range"] = lowered["content-range"]
        if lowered.get("retry-after"):
            headers["Retry-After"] = lowered["retry-after"]
        raise ApiProblem(
            exc.status,
            exc.payload.get("message") or "媒体不可用",
            exc.payload.get("data"),
            headers,
            error=exc.payload.get("error"),
            request_id=exc.payload.get("request_id") or lowered.get("x-request-id"),
        ) from exc
    except BackendUnavailable as exc:
        raise ApiProblem(503, "后端不可达，暂时无法读取媒体") from exc


def media_link(ctx: Context, path: str) -> dict[str, Any]:
    """换取媒体短期签名链接（后端关闭游客访问时需要）。"""
    target = (path or "").strip()
    if not target.startswith("/media/") or ".." in target or "?" in target or "#" in target:
        raise ApiProblem(422, "path 必须是以 /media/ 开头的相对路径")
    return ctx.json("POST", "/media/link", json_body={"path": target}) or {}


def audio_link(ctx: Context, track_id: int) -> dict[str, Any]:
    """换取歌曲音频签名链接；外部音源原样返回。"""
    return ctx.json("POST", f"/tracks/{track_id}/audio-link") or {}


def scan_orphans(ctx: Context) -> dict[str, Any]:
    """扫描无内容引用的媒体文件与登记行（2.14.0，仅管理员，权限由后端判定）。"""
    data = ctx.json("GET", "/media/orphans") or {}
    items = [item for item in (data.get("items") or []) if isinstance(item, dict)]
    return {
        "items": items,
        "total": int(data.get("total") or len(items)),
        "total_size": int(data.get("total_size") or 0),
        "dangling": [str(path) for path in (data.get("dangling") or [])],
    }


def clean_orphans(ctx: Context) -> dict[str, Any]:
    """删除全部空引用媒体文件与登记行（2.14.0，仅管理员）。"""
    data = ctx.json("DELETE", "/media/orphans") or {}
    return {
        "deleted_files": int(data.get("deleted_files") or 0),
        "deleted_records": int(data.get("deleted_records") or 0),
        "freed_bytes": int(data.get("freed_bytes") or 0),
        "failed": [item for item in (data.get("failed") or []) if isinstance(item, dict)],
    }
