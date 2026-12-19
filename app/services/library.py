"""曲库：艺人、专辑、歌曲、歌词。

所有对外返回的数据都在这里归一化，
界面拿到什么就直接渲染什么，不用再在前端做字段兜底。
"""

from __future__ import annotations

import re
from typing import Any

from ..errors import ApiProblem
from .base import Context

MAX_TAGS = 20
MAX_TAG_LEN = 64
TRACK_LIMIT = 100

# 后端各列表接口允许的排序字段，传错会直接 422，这里先拦一道。
SORTS = {
    "album": ("created_at", "updated_at", "views", "score", "release", "title"),
    "artist": ("name", "created_at", "albums"),
    "track": ("created_at", "title", "release"),
}


def check_sort(params: dict[str, Any], kind: str) -> dict[str, Any]:
    value = str(params.get("sort") or "").strip()
    if not value:
        return params
    allowed = SORTS[kind]
    if value not in allowed:
        raise ApiProblem(422, f"sort 只能是 {' / '.join(allowed)}")
    return params


# ------------------------------ 归一化 ------------------------------

def normalize_album(album: dict[str, Any]) -> dict[str, Any]:
    artists = album.get("artists") or []
    if not artists and isinstance(album.get("artist"), dict):
        artists = [album["artist"]]
    album["artists"] = artists
    album["tags"] = list(album.get("tags") or [])
    album["album_type"] = album.get("album_type") or "album"
    album["is_public"] = bool(album.get("is_public", True))
    album["track_count"] = int(album.get("track_count") or 0)
    album["view_count"] = int(album.get("view_count") or 0)
    album["score"] = album.get("score")
    album["description"] = album.get("description") or ""
    return album


def normalize_track(track: dict[str, Any]) -> dict[str, Any]:
    artists = track.get("artists") or []
    album = track.get("album") if isinstance(track.get("album"), dict) else {}
    if not artists and isinstance(album.get("artist"), dict):
        artists = [album["artist"]]
    track["artists"] = artists
    track["tags"] = list(track.get("tags") or [])
    track["album"] = album
    track["has_lyrics"] = bool(track.get("has_lyrics"))
    track["comment_count"] = int(track.get("comment_count") or 0)
    track["duration_sec"] = track.get("duration_sec")
    return track


def normalize_artist(artist: dict[str, Any]) -> dict[str, Any]:
    artist["album_count"] = int(artist.get("album_count") or 0)
    artist["track_count"] = int(artist.get("track_count") or 0)
    artist["bio"] = artist.get("bio") or ""
    return artist


def normalize_page(data: Any, item_normalizer) -> dict[str, Any]:
    """统一分页结构；后端偶尔少给字段，这里补齐。"""
    data = data if isinstance(data, dict) else {}
    items = [item for item in (data.get("items") or []) if isinstance(item, dict)]
    page_size = int(data.get("page_size") or len(items) or 20)
    total = int(data.get("total") or len(items))
    total_pages = int(data.get("total_pages") or max(1, -(-total // max(1, page_size))))
    return {
        "items": [item_normalizer(item) for item in items],
        "total": total,
        "page": int(data.get("page") or 1),
        "page_size": page_size,
        "total_pages": total_pages,
    }


# ------------------------------ 参数校验 ------------------------------

def parse_ids(value: Any, field: str = "artist_ids") -> list[int]:
    """把各种形态的 ID 输入统一成去重后的整数列表。"""
    if value in (None, "", []):
        return []
    if isinstance(value, str):
        parts: list[Any] = re.split(r"[,\s]+", value.strip())
    elif isinstance(value, (list, tuple)):
        parts = list(value)
    else:
        raise ApiProblem(422, f"{field} 格式错误")
    result: list[int] = []
    for part in parts:
        if part in ("", None):
            continue
        if isinstance(part, bool):
            raise ApiProblem(422, f"{field} 格式错误")
        try:
            number = int(part)
        except (TypeError, ValueError) as exc:
            raise ApiProblem(422, f"{field} 必须是整数") from exc
        if number <= 0:
            raise ApiProblem(422, f"{field} 必须大于 0")
        if number not in result:
            result.append(number)
    return result


def parse_tags(value: Any) -> list[str]:
    """标签：逗号、顿号或空白分隔，去重，最多 20 个、每项 64 字。"""
    if value in (None, "", []):
        return []
    if isinstance(value, str):
        parts: list[Any] = re.split(r"[,，、\s]+", value)
    elif isinstance(value, (list, tuple)):
        parts = list(value)
    else:
        raise ApiProblem(422, "标签格式错误")
    result: list[str] = []
    for part in parts:
        text = str(part).strip()
        if not text:
            continue
        if len(text) > MAX_TAG_LEN:
            raise ApiProblem(422, "单个标签不能超过 64 个字符")
        if text not in result:
            result.append(text)
    if len(result) > MAX_TAGS:
        raise ApiProblem(422, "标签最多 20 个")
    return result


def parse_optional_float(value: Any, field: str) -> float | None:
    if value in (None, ""):
        return None
    if isinstance(value, bool):
        raise ApiProblem(422, f"{field} 必须是数字")
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise ApiProblem(422, f"{field} 必须是数字") from exc
    if number != number or number < 0:
        raise ApiProblem(422, f"{field} 必须大于等于 0")
    return number


def parse_int(value: Any, field: str, *, minimum: int = 0) -> int | None:
    if value in (None, ""):
        return None
    if isinstance(value, bool):
        raise ApiProblem(422, f"{field} 必须是整数")
    try:
        number = int(value)
    except (TypeError, ValueError) as exc:
        raise ApiProblem(422, f"{field} 必须是整数") from exc
    if number < minimum:
        raise ApiProblem(422, f"{field} 不能小于 {minimum}")
    return number


# ------------------------------ 专辑 ------------------------------

def list_albums(ctx: Context, params: dict[str, Any]) -> dict[str, Any]:
    data = ctx.json("GET", "/albums", query=check_sort(params, "album"))
    return normalize_page(data, normalize_album)


def my_albums(ctx: Context, params: dict[str, Any]) -> dict[str, Any]:
    data = ctx.json("GET", "/albums/mine", query=params)
    return normalize_page(data, normalize_album)


def recommended_albums(ctx: Context, params: dict[str, Any]) -> list[dict[str, Any]]:
    data = ctx.json("GET", "/albums/recommendations", query=params) or []
    items = data.get("items") if isinstance(data, dict) else data
    return [normalize_album(item) for item in (items or []) if isinstance(item, dict)]


def album_detail(ctx: Context, album_id: int, *, count_view: bool = True) -> dict[str, Any]:
    query = {} if count_view else {"count_view": "false"}
    data = ctx.json("GET", f"/albums/{album_id}", query=query) or {}
    album = normalize_album(data)
    owner_id = data.get("owner_id")
    album["owner_id"] = owner_id
    # 详情曲目来自 tracks_out，不含 album；回填专辑概要，使其与其它接口的
    # TrackWithAlbum 一致，封面/所属专辑/所有权判断才有数据可用。
    brief = {
        "id": album.get("id"),
        "title": album.get("title"),
        "cover_url": album.get("cover_url"),
        "artist": album.get("artist"),
        "artists": album.get("artists"),
        "owner_id": owner_id,
    }
    tracks = []
    for raw in (data.get("tracks") or []):
        if not isinstance(raw, dict):
            continue
        own = raw.get("album") if isinstance(raw.get("album"), dict) else {}
        raw["album"] = {**brief, **own}
        tracks.append(normalize_track(raw))
    album["tracks"] = tracks
    return album


def create_album(ctx: Context, body: dict[str, Any]) -> dict[str, Any]:
    title = str(body.get("title") or "").strip()
    if not title:
        raise ApiProblem(422, "请填写专辑名称")
    artist_ids = parse_ids(body.get("artist_ids") or body.get("artist_id"))
    if not artist_ids:
        raise ApiProblem(422, "请至少选择一位艺人")
    payload: dict[str, Any] = {
        "artist_id": artist_ids[0],
        "title": title,
        "artist_ids": artist_ids,
    }
    for key in ("cover_url", "description", "album_type", "release_date", "score"):
        value = body.get(key)
        if value not in (None, ""):
            payload[key] = value
    if "is_public" in body:
        payload["is_public"] = bool(body.get("is_public"))
    tags = parse_tags(body.get("tags"))
    if tags:
        payload["tags"] = tags
    return normalize_album(ctx.json("POST", "/albums", json_body=payload) or {})


def update_album(ctx: Context, album_id: int, body: dict[str, Any]) -> dict[str, Any]:
    payload: dict[str, Any] = {}
    if "title" in body:
        title = str(body.get("title") or "").strip()
        if not title:
            raise ApiProblem(422, "专辑名称不能为空")
        payload["title"] = title
    if "artist_ids" in body:
        artist_ids = parse_ids(body.get("artist_ids"))
        if not artist_ids:
            raise ApiProblem(422, "请至少选择一位艺人")
        # artist_ids 是整体替换语义：不在列表里的旧关联会被移除。
        payload["artist_ids"] = artist_ids
    if "cover_url" in body:
        payload["cover_url"] = body.get("cover_url") or None
    if "description" in body:
        payload["description"] = body.get("description") or None
    if "album_type" in body:
        payload["album_type"] = body.get("album_type") or "album"
    if "release_date" in body:
        payload["release_date"] = body.get("release_date") or None
    if "score" in body:
        payload["score"] = parse_optional_float(body.get("score"), "score")
    if "is_public" in body:
        payload["is_public"] = bool(body.get("is_public"))
    if "tags" in body:
        payload["tags"] = parse_tags(body.get("tags"))
    if not payload:
        raise ApiProblem(422, "没有需要更新的字段")
    return normalize_album(ctx.json("PATCH", f"/albums/{album_id}", json_body=payload) or {})


def delete_album(ctx: Context, album_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/albums/{album_id}") or {"deleted": album_id}


# ------------------------------ 艺人 ------------------------------

def list_artists(ctx: Context, params: dict[str, Any]) -> dict[str, Any]:
    data = ctx.json("GET", "/artists", query=check_sort(params, "artist"))
    return normalize_page(data, normalize_artist)


def my_artists(ctx: Context, params: dict[str, Any]) -> dict[str, Any]:
    """我创建的艺人。"""
    data = ctx.json("GET", "/artists/mine", query=params)
    return normalize_page(data, normalize_artist)


def artist_detail(ctx: Context, artist_id: int) -> dict[str, Any]:
    data = ctx.json("GET", f"/artists/{artist_id}") or {}
    artist = normalize_artist(data)
    artist["albums"] = [normalize_album(item) for item in (data.get("albums") or [])]
    artist["owner_id"] = data.get("owner_id")
    return artist


def artist_tracks(ctx: Context, artist_id: int, params: dict[str, Any]) -> dict[str, Any]:
    data = ctx.json("GET", f"/artists/{artist_id}/tracks", query=check_sort(params, "track"))
    return normalize_page(data, normalize_track)


def create_artist(ctx: Context, body: dict[str, Any]) -> dict[str, Any]:
    name = str(body.get("name") or "").strip()
    if not name:
        raise ApiProblem(422, "请填写艺人名称")
    payload: dict[str, Any] = {"name": name}
    for key in ("cover_url", "bio"):
        value = body.get(key)
        if value not in (None, ""):
            payload[key] = value
    return normalize_artist(ctx.json("POST", "/artists", json_body=payload) or {})


def update_artist(ctx: Context, artist_id: int, body: dict[str, Any]) -> dict[str, Any]:
    payload: dict[str, Any] = {}
    if "name" in body:
        name = str(body.get("name") or "").strip()
        if not name:
            raise ApiProblem(422, "艺人名称不能为空")
        payload["name"] = name
    if "cover_url" in body:
        payload["cover_url"] = body.get("cover_url") or None
    if "bio" in body:
        payload["bio"] = body.get("bio") or None
    if not payload:
        raise ApiProblem(422, "没有需要更新的字段")
    return normalize_artist(ctx.json("PATCH", f"/artists/{artist_id}", json_body=payload) or {})


def delete_artist(ctx: Context, artist_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/artists/{artist_id}") or {"deleted": artist_id}


# ------------------------------ 歌曲 ------------------------------

def list_tracks(ctx: Context, params: dict[str, Any]) -> dict[str, Any]:
    data = ctx.json("GET", "/tracks", query=check_sort(params, "track"))
    return normalize_page(data, normalize_track)


def track_detail(ctx: Context, track_id: int) -> dict[str, Any]:
    return normalize_track(ctx.json("GET", f"/tracks/{track_id}") or {})


def create_track(ctx: Context, album_id: int, body: dict[str, Any]) -> dict[str, Any]:
    artist_ids = parse_ids(body.get("artist_ids"))
    if not artist_ids:
        raise ApiProblem(422, "请至少选择一位艺人")
    payload: dict[str, Any] = {"artist_ids": artist_ids}
    title = str(body.get("title") or "").strip()
    if title:
        payload["title"] = title
    audio_url = str(body.get("audio_url") or "").strip()
    if audio_url:
        payload["audio_url"] = audio_url
    duration = parse_optional_float(body.get("duration_sec"), "duration_sec")
    if duration is not None:
        payload["duration_sec"] = duration
    order_index = parse_int(body.get("order_index"), "order_index")
    if order_index is not None:
        payload["order_index"] = order_index
    tags = parse_tags(body.get("tags"))
    if tags:
        payload["tags"] = tags
    return normalize_track(ctx.json("POST", f"/albums/{album_id}/tracks", json_body=payload) or {})


def update_track(ctx: Context, track_id: int, body: dict[str, Any]) -> dict[str, Any]:
    """无损修改：改标题/艺人/专辑/顺序/时长/标签一次完成，不删歌不重传。"""
    payload: dict[str, Any] = {}
    if "title" in body:
        title = str(body.get("title") or "").strip()
        if not title:
            raise ApiProblem(422, "歌曲标题不能为空")
        payload["title"] = title
    if "artist_ids" in body:
        artist_ids = parse_ids(body.get("artist_ids"))
        if not artist_ids:
            raise ApiProblem(422, "请至少选择一位艺人")
        payload["artist_ids"] = artist_ids
    if "album_id" in body:
        album_id = parse_int(body.get("album_id"), "album_id", minimum=1)
        if album_id is None:
            raise ApiProblem(422, "album_id 必须是正整数")
        payload["album_id"] = album_id
    if "order_index" in body:
        order_index = parse_int(body.get("order_index"), "order_index")
        if order_index is not None:
            payload["order_index"] = order_index
    if "duration_sec" in body:
        payload["duration_sec"] = parse_optional_float(body.get("duration_sec"), "duration_sec")
    if "tags" in body:
        payload["tags"] = parse_tags(body.get("tags"))
    if not payload:
        raise ApiProblem(422, "没有需要更新的字段")
    return normalize_track(ctx.json("PATCH", f"/tracks/{track_id}", json_body=payload) or {})


def delete_track(ctx: Context, track_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/tracks/{track_id}") or {"deleted": track_id}


def reorder_tracks(ctx: Context, album_id: int, track_ids: Any) -> dict[str, Any]:
    ids = parse_ids(track_ids, "track_ids")
    if not ids:
        raise ApiProblem(422, "请提供完整的歌曲顺序")
    return ctx.json(
        "POST",
        f"/albums/{album_id}/tracks/reorder",
        json_body={"track_ids": ids},
    ) or {"ok": True}


# ------------------------------ 歌词 ------------------------------

def get_lyrics(ctx: Context, track_id: int) -> dict[str, Any]:
    return ctx.json("GET", f"/tracks/{track_id}/lyrics") or {"track_id": track_id, "lyrics": ""}


def save_lyrics(ctx: Context, track_id: int, lyrics: str) -> dict[str, Any]:
    text = lyrics or ""
    if not text.strip():
        raise ApiProblem(422, "歌词不能为空，清空请使用删除操作")
    if len(text) > 200000:
        raise ApiProblem(422, "歌词最多 200000 个字符")
    if len(text.splitlines()) > 10000:
        raise ApiProblem(422, "歌词最多 10000 行")
    return ctx.json("PUT", f"/tracks/{track_id}/lyrics", json_body={"lyrics": text}) or {}


def delete_lyrics(ctx: Context, track_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/tracks/{track_id}/lyrics") or {"deleted": True}
