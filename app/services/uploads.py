"""上传：封面、头像、专辑新曲、换源。

文件从 Werkzeug 的临时存储直接流向后端，不会整块读进内存。
"""

from __future__ import annotations

from typing import Any

from ..errors import ApiProblem
from .base import Context
from .library import parse_ids, parse_optional_float, parse_tags

IMAGE_LIMIT = 10 * 1024 * 1024
IMAGE_TYPES = ("image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp")
AUDIO_TYPES = ("audio/mpeg", "audio/flac", "audio/wav", "audio/x-wav", "audio/mp4",
               "audio/aac", "audio/ogg", "audio/opus")


def _file_info(storage) -> tuple[str, str, int, Any]:
    """从上传对象取出文件名、类型、大小与可读流。"""
    if storage is None:
        raise ApiProblem(422, "请选择要上传的文件")
    stream = storage.stream
    try:
        stream.seek(0, 2)
        size = stream.tell()
        stream.seek(0)
    except (OSError, ValueError) as exc:
        raise ApiProblem(422, "无法读取上传的文件") from exc
    filename = storage.filename or "upload.bin"
    content_type = storage.content_type or "application/octet-stream"
    return filename, content_type, size, stream


def upload_image(ctx: Context, kind: str, storage) -> dict[str, Any]:
    if kind not in ("cover", "avatar"):
        raise ApiProblem(422, "kind 只能是 cover / avatar")
    filename, content_type, size, stream = _file_info(storage)
    if size <= 0:
        raise ApiProblem(422, "上传内容为空")
    if size > IMAGE_LIMIT:
        raise ApiProblem(413, "图片不能超过 10MB")
    if content_type not in IMAGE_TYPES:
        raise ApiProblem(422, "只支持 jpg / png / webp / gif / bmp 图片")
    response = ctx.backend.upload(
        f"/files/upload?kind={kind}",
        token=ctx.session.access_token,
        fields=[],
        file_obj=stream,
        file_size=size,
        filename=filename,
        content_type=content_type,
        client_ip=ctx.client_ip,
        user_agent=ctx.user_agent,
    )
    return _unwrap(response)


def upload_album_track(ctx: Context, album_id: int, storage, meta: dict[str, Any]) -> dict[str, Any]:
    """向专辑上传一首新曲；artist_ids 必填。"""
    filename, content_type, size, stream = _file_info(storage)
    if size <= 0:
        raise ApiProblem(422, "上传内容为空")
    if size > ctx.backend.cfg.max_upload_bytes:
        raise ApiProblem(413, f"文件超过上限 {ctx.backend.cfg.max_upload_mb}MB")
    if content_type not in AUDIO_TYPES:
        raise ApiProblem(422, "只支持 mp3 / flac / wav / m4a / aac / ogg / opus 音频")

    artist_ids = parse_ids(meta.get("artist_ids"))
    if not artist_ids:
        raise ApiProblem(422, "必须指定至少一位参与艺人")

    fields: list[tuple[str, str]] = [("artist_ids", str(artist_id)) for artist_id in artist_ids]
    title = str(meta.get("title") or "").strip()
    if title:
        fields.append(("title", title))
    tags = parse_tags(meta.get("tags"))
    if tags:
        fields.append(("tags", "、".join(tags)))
    duration = parse_optional_float(meta.get("duration_sec"), "duration_sec")
    if duration is not None:
        fields.append(("duration_sec", f"{duration:.3f}"))
    order_index = meta.get("order_index")
    if order_index not in (None, ""):
        fields.append(("order_index", str(int(order_index))))

    response = ctx.backend.upload(
        f"/albums/{album_id}/tracks/upload",
        token=ctx.session.access_token,
        fields=fields,
        file_obj=stream,
        file_size=size,
        filename=filename,
        content_type=content_type,
        client_ip=ctx.client_ip,
        user_agent=ctx.user_agent,
    )
    return _unwrap(response)


def upload_track_audio(ctx: Context, track_id: int, storage, meta: dict[str, Any]) -> dict[str, Any]:
    """更换音源：歌曲 ID、歌词、评论、收藏与历史都保持不变。"""
    filename, content_type, size, stream = _file_info(storage)
    if size <= 0:
        raise ApiProblem(422, "上传内容为空")
    if size > ctx.backend.cfg.max_upload_bytes:
        raise ApiProblem(413, f"文件超过上限 {ctx.backend.cfg.max_upload_mb}MB")
    if content_type not in AUDIO_TYPES:
        raise ApiProblem(422, "只支持 mp3 / flac / wav / m4a / aac / ogg / opus 音频")

    fields: list[tuple[str, str]] = []
    duration = parse_optional_float(meta.get("duration_sec"), "duration_sec")
    if duration is not None:
        fields.append(("duration_sec", f"{duration:.3f}"))

    response = ctx.backend.upload(
        f"/tracks/{track_id}/audio",
        token=ctx.session.access_token,
        fields=fields,
        file_obj=stream,
        file_size=size,
        filename=filename,
        content_type=content_type,
        client_ip=ctx.client_ip,
        user_agent=ctx.user_agent,
    )
    return _unwrap(response)


def _unwrap(response) -> dict[str, Any]:
    payload = response.payload
    if response.status >= 400 or payload.get("code") not in (0, None):
        code = payload.get("code")
        status = response.status if response.status >= 400 else int(code or 400)
        raise ApiProblem(
            status,
            payload.get("message") or f"上传失败（HTTP {response.status}）",
            payload.get("data"),
        )
    return payload.get("data") or {}
