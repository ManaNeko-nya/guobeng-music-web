"""媒体接口：文件转发与签名链接。"""

from __future__ import annotations

from flask import Blueprint, Response, request

from ..services import media
from .helpers import body, ctx, ok, require_login

bp = Blueprint("media", __name__)

CHUNK = 64 * 1024


@bp.get("/api/media/orphans")
def media_orphans():
    """扫描无内容引用的媒体资源（仅管理员，后端判定角色）。"""
    require_login()
    return ok(media.scan_orphans(ctx()))


@bp.delete("/api/media/orphans")
def clean_media_orphans():
    """清理全部无内容引用的媒体资源（仅管理员）。"""
    require_login()
    return ok(media.clean_orphans(ctx()))


@bp.get("/api/media/<path:path>")
def serve(path: str):
    """把后端的媒体文件原样转发给浏览器，保留 Range / 206。"""
    relative = media.safe_relative_path(path)
    # 后端关闭游客访问时，媒体靠 exp/sig 短期签名链接鉴权，原样转发给后端。
    query = {key: value for key, value in request.args.items() if key in ("exp", "sig")}
    stream = media.open_stream(
        ctx(),
        relative,
        range_header=request.headers.get("range"),
        method=request.method,
        query=query or None,
    )
    headers = {
        key: value
        for key, value in stream.headers.items()
        if key.lower() in media.FORWARD_HEADERS
    }
    headers["Cache-Control"] = "private, max-age=3600"

    if request.method == "HEAD":
        stream.close()
        return Response(status=stream.status, headers=headers)

    def generate():
        try:
            while True:
                chunk = stream.response.read(CHUNK)
                if not chunk:
                    break
                yield chunk
        finally:
            stream.close()

    return Response(generate(), status=stream.status, headers=headers, direct_passthrough=True)


@bp.post("/api/media/link")
def media_link():
    """换取媒体短期签名链接。"""
    return ok(media.media_link(ctx(), body().get("path")))


@bp.post("/api/tracks/<int:track_id>/audio-link")
def audio_link(track_id: int):
    """换取歌曲音频签名链接；外部音源原样返回。"""
    return ok(media.audio_link(ctx(), track_id))
