"""上传接口：封面、头像、专辑新曲、换源。"""

from __future__ import annotations

from flask import Blueprint, request

from ..services import uploads
from .helpers import ctx, ok, require_login

bp = Blueprint("uploads", __name__)


def _meta() -> dict:
    """表单里的附加字段，统一放这里解析。"""
    payload: dict = {}
    for key in request.form:
        payload[key] = request.form.get(key)
    return payload


@bp.post("/api/uploads/image")
def upload_image():
    require_login()
    kind = request.args.get("kind", "cover")
    storage = request.files.get("file")
    return ok(uploads.upload_image(ctx(), kind, storage, request.headers.get("Idempotency-Key")))


@bp.post("/api/uploads/album-track")
def upload_album_track():
    require_login()
    album_id = request.args.get("album_id", "")
    if not album_id.isdigit():
        from ..errors import ApiProblem

        raise ApiProblem(422, "缺少 album_id")
    storage = request.files.get("file")
    return ok(uploads.upload_album_track(ctx(), int(album_id), storage, _meta()))


@bp.post("/api/uploads/track-audio")
def upload_track_audio():
    require_login()
    track_id = request.args.get("track_id", "")
    if not track_id.isdigit():
        from ..errors import ApiProblem

        raise ApiProblem(422, "缺少 track_id")
    storage = request.files.get("file")
    return ok(uploads.upload_track_audio(ctx(), int(track_id), storage, _meta()))
