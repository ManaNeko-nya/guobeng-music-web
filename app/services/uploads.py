"""上传：封面、头像、专辑新曲、换源。

文件从 Werkzeug 的临时存储直接流向后端，不会整块读进内存。
后端先按扩展名放行再校验文件头，这里只做同名规则的前置拦截。
"""

from __future__ import annotations

from typing import Any

from ..errors import ApiProblem
from .base import Context, problem_from_response
from .library import parse_ids, parse_int, parse_optional_float, parse_tags

IMAGE_LIMIT = 10 * 1024 * 1024
IMAGE_EXTS = ("jpg", "jpeg", "png", "webp", "gif", "bmp")
AUDIO_EXTS = ("mp3", "flac", "wav", "m4a", "aac", "ogg", "opus")
KINDS = ("cover", "avatar")
IDEMPOTENCY_MAX = 128


def _file_info(storage) -> tuple[str, int, Any]:
    """从上传对象取出文件名、大小与可读流。"""
    if storage is None:
        raise ApiProblem(400, "缺少上传文件")
    stream = storage.stream
    try:
        stream.seek(0, 2)
        size = stream.tell()
        stream.seek(0)
    except (OSError, ValueError) as exc:
        raise ApiProblem(400, "无法读取上传的文件") from exc
    filename = storage.filename or "upload.bin"
    return filename, size, stream


def _extension(filename: str) -> str:
    return filename.rsplit(".", 1)[-1].lower() if "." in filename else ""


def _validate(storage, exts: tuple[str, ...], limit: int, label: str, limit_text: str):
    filename, size, stream = _file_info(storage)
    if size <= 0:
        raise ApiProblem(400, "上传内容为空")
    if size > limit:
        raise ApiProblem(400, f"{label}不能超过 {limit_text}")
    suffix = _extension(filename)
    if suffix not in exts:
        raise ApiProblem(400, f"{label}格式不支持，允许：{', '.join(exts)}")
    return filename, size, stream


def _idempotency_header(value: str | None) -> dict[str, str]:
    text = str(value or "").strip()
    if not text:
        return {}
    if len(text) > IDEMPOTENCY_MAX:
        message = f"长度不能超过 {IDEMPOTENCY_MAX} 个字符"
        raise ApiProblem(
            422,
            "Idempotency-Key " + message,
            {"errors": [{"field": "header.Idempotency-Key", "message": message}]},
        )
    try:
        text.encode("latin-1")
    except UnicodeEncodeError as exc:
        message = "不是合法的请求头文本"
        raise ApiProblem(
            422,
            "Idempotency-Key " + message,
            {"errors": [{"field": "header.Idempotency-Key", "message": message}]},
        ) from exc
    return {"Idempotency-Key": text}


def upload_image(
    ctx: Context,
    kind: str,
    storage,
    idempotency_key: str | None = None,
) -> dict[str, Any]:
    if kind not in KINDS:
        raise ApiProblem(400, f"不支持的上传类型：{kind}")
    filename, size, stream = _validate(storage, IMAGE_EXTS, IMAGE_LIMIT, "图片", " 10MB")
    response = ctx.backend.upload(
        f"/files/upload?kind={kind}",
        token=ctx.token,
        fields=[],
        file_obj=stream,
        file_size=size,
        filename=filename,
        content_type=storage.content_type or "application/octet-stream",
        client_ip=ctx.client_ip,
        user_agent=ctx.user_agent,
        extra_headers=_idempotency_header(idempotency_key),
    )
    return _unwrap(response)


def upload_album_track(ctx: Context, album_id: int, storage, meta: dict[str, Any]) -> dict[str, Any]:
    """向专辑上传一首新曲；artist_ids 必填。"""
    limit_mb = ctx.backend.cfg.max_upload_mb
    filename, size, stream = _validate(
        storage, AUDIO_EXTS, ctx.backend.cfg.max_upload_bytes, "音频", f"{limit_mb}MB"
    )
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
    order_index = parse_int(meta.get("order_index"), "order_index")
    if order_index is not None:
        fields.append(("order_index", str(order_index)))

    response = ctx.backend.upload(
        f"/albums/{album_id}/tracks/upload",
        token=ctx.token,
        fields=fields,
        file_obj=stream,
        file_size=size,
        filename=filename,
        content_type=storage.content_type or "application/octet-stream",
        client_ip=ctx.client_ip,
        user_agent=ctx.user_agent,
    )
    return _unwrap(response)


def upload_track_audio(ctx: Context, track_id: int, storage, meta: dict[str, Any]) -> dict[str, Any]:
    """更换音源：歌曲 ID、歌词、评论、收藏与历史都保持不变。"""
    limit_mb = ctx.backend.cfg.max_upload_mb
    filename, size, stream = _validate(
        storage, AUDIO_EXTS, ctx.backend.cfg.max_upload_bytes, "音频", f"{limit_mb}MB"
    )
    fields: list[tuple[str, str]] = []
    duration = parse_optional_float(meta.get("duration_sec"), "duration_sec")
    if duration is not None:
        fields.append(("duration_sec", f"{duration:.3f}"))

    response = ctx.backend.upload(
        f"/tracks/{track_id}/audio",
        token=ctx.token,
        fields=fields,
        file_obj=stream,
        file_size=size,
        filename=filename,
        content_type=storage.content_type or "application/octet-stream",
        client_ip=ctx.client_ip,
        user_agent=ctx.user_agent,
    )
    return _unwrap(response)


def _unwrap(response) -> dict[str, Any]:
    problem = problem_from_response(response, gate_message=False)
    if problem:
        raise problem
    payload = response.payload if isinstance(response.payload, dict) else {}
    return payload.get("data") or {}
