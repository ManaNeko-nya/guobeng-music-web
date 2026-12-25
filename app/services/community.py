"""社区：评论、收藏、播放历史。"""

from __future__ import annotations

from typing import Any

from ..errors import ApiProblem
from .base import Context
from .library import (
    normalize_page,
    normalize_track,
    parse_ids,
    parse_int,
)

MAX_COMMENT = 1000
MAX_LIST_NAME = 64
MAX_CHECK_IDS = 200
MAX_INT64 = 9223372036854775807


# ------------------------------ 评论 ------------------------------

def normalize_comment(comment: dict[str, Any]) -> dict[str, Any]:
    comment["replies"] = [
        item for item in (comment.get("replies") or []) if isinstance(item, dict)
    ]
    comment["author"] = comment.get("author") or "匿名"
    return comment


def list_comments(ctx: Context, track_id: int, params: dict[str, Any]) -> dict[str, Any]:
    data = ctx.json("GET", f"/tracks/{track_id}/comments", query=params)
    page = normalize_page(data, normalize_comment)
    for item in page["items"]:
        item["replies"] = [normalize_comment(reply) for reply in item["replies"]]
    return page


def create_comment(ctx: Context, track_id: int, body: dict[str, Any]) -> dict[str, Any]:
    content = str(body.get("content") or "").strip()
    if not content:
        raise ApiProblem(422, "评论内容不能为空")
    if len(content) > MAX_COMMENT:
        raise ApiProblem(422, f"评论最多 {MAX_COMMENT} 个字符")
    payload: dict[str, Any] = {"content": content}
    parent_id = parse_int(body.get("parent_id"), "parent_id", minimum=1)
    if parent_id is not None:
        payload["parent_id"] = parent_id
    return normalize_comment(ctx.json("POST", f"/tracks/{track_id}/comments", json_body=payload) or {})


def delete_comment(ctx: Context, comment_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/comments/{comment_id}") or {"deleted": comment_id}


def clear_comments(ctx: Context, track_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/tracks/{track_id}/comments") or {"deleted": 0}


# ------------------------------ 收藏列表 ------------------------------

def list_favorite_lists(ctx: Context) -> list[dict[str, Any]]:
    data = ctx.json("GET", "/favorite-lists") or []
    items = data.get("items") if isinstance(data, dict) else data
    result = []
    for item in items or []:
        if not isinstance(item, dict):
            continue
        item["count"] = int(item.get("count") or 0)
        result.append(item)
    return result


def create_favorite_list(ctx: Context, name: str) -> dict[str, Any]:
    text = (name or "").strip()
    if not text:
        raise ApiProblem(422, "请填写列表名称")
    if len(text) > MAX_LIST_NAME:
        raise ApiProblem(422, f"列表名称最多 {MAX_LIST_NAME} 个字符")
    return ctx.json("POST", "/favorite-lists", json_body={"name": text}) or {}


def rename_favorite_list(ctx: Context, list_id: int, name: str) -> dict[str, Any]:
    text = (name or "").strip()
    if not text:
        raise ApiProblem(422, "请填写列表名称")
    return ctx.json("PATCH", f"/favorite-lists/{list_id}", json_body={"name": text}) or {}


def delete_favorite_list(ctx: Context, list_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/favorite-lists/{list_id}") or {"deleted": list_id}


def order_favorite_lists(ctx: Context, list_ids: Any) -> dict[str, Any]:
    ids = parse_ids(list_ids, "list_ids")
    if not ids:
        raise ApiProblem(422, "请提供完整的列表顺序")
    return ctx.json("PUT", "/favorite-lists/order", json_body={"list_ids": ids}) or {"ok": True}


def order_favorite_tracks(ctx: Context, list_id: int, track_ids: Any) -> dict[str, Any]:
    ids = parse_ids(track_ids, "track_ids")
    if not ids:
        raise ApiProblem(422, "请提供完整的歌曲顺序")
    return ctx.json("PUT", f"/favorite-lists/{list_id}/order", json_body={"track_ids": ids}) or {"ok": True}


# ------------------------------ 收藏 ------------------------------

def list_favorites(ctx: Context, params: dict[str, Any]) -> dict[str, Any]:
    data = ctx.json("GET", "/favorites", query=params)
    return normalize_page(data, lambda item: item)


def add_favorite(ctx: Context, body: dict[str, Any]) -> dict[str, Any]:
    track_ids = parse_ids(body.get("track_id"), "track_id")
    if not track_ids:
        raise ApiProblem(422, "请指定歌曲")
    list_ids = parse_ids(body.get("list_ids"), "list_ids")
    if not list_ids:
        raise ApiProblem(422, "请至少选择一个收藏列表")
    payload: dict[str, Any] = {"track_id": track_ids[0], "list_ids": list_ids}
    if body.get("collected_at"):
        payload["collected_at"] = body["collected_at"]
    return ctx.json("POST", "/favorites", json_body=payload) or {}


def update_favorite(ctx: Context, track_id: int, body: dict[str, Any]) -> dict[str, Any]:
    payload: dict[str, Any] = {}
    if "list_ids" in body:
        payload["list_ids"] = parse_ids(body.get("list_ids"), "list_ids")
    if "collected_at" in body:
        payload["collected_at"] = body.get("collected_at")
    if not payload:
        raise ApiProblem(422, "没有需要更新的字段")
    return ctx.json("PATCH", f"/favorites/{track_id}", json_body=payload) or {}


def remove_favorite(ctx: Context, track_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/favorites/{track_id}") or {"deleted": track_id}


def check_favorite(ctx: Context, track_id: int) -> dict[str, Any]:
    data = ctx.json("GET", f"/favorites/check/{track_id}") or {}
    return {
        "track_id": int(data.get("track_id") or track_id),
        "favorited": bool(data.get("favorited")),
        "list_ids": [int(value) for value in (data.get("list_ids") or [])],
        "collected_at": data.get("collected_at"),
    }


def _parse_check_ids(raw: Any) -> list[int]:
    """与后端一致：任一段不是正整数或总数超 200 直接 422，不静默丢弃。"""
    text = str(raw or "").strip()
    if not text:
        return []
    ids: list[int] = []
    for part in text.split(","):
        token = part.strip()
        if not token.isdigit():
            raise ApiProblem(
                422,
                f"包含非法歌曲 ID：{token}",
                {"errors": [{"field": "track_ids", "message": f"包含非法歌曲 ID：{token}"}]},
            )
        number = int(token)
        if number < 1 or number > MAX_INT64:
            raise ApiProblem(
                422,
                f"包含非法歌曲 ID：{token}",
                {"errors": [{"field": "track_ids", "message": f"包含非法歌曲 ID：{token}"}]},
            )
        ids.append(number)
        if len(ids) > MAX_CHECK_IDS:
            message = f"一次最多查询 {MAX_CHECK_IDS} 个歌曲 ID"
            raise ApiProblem(
                422,
                message,
                {"errors": [{"field": "track_ids", "message": message}]},
            )
    return ids


def check_favorites(ctx: Context, track_ids: Any) -> list[dict[str, Any]]:
    ids = _parse_check_ids(track_ids)
    if not ids:
        return []
    data = ctx.json("GET", "/favorites/check-batch", query={"track_ids": ",".join(str(i) for i in ids)})
    items = data.get("items") if isinstance(data, dict) else data
    return [item for item in (items or []) if isinstance(item, dict)]


# ------------------------------ 播放历史 ------------------------------

def list_history(ctx: Context, params: dict[str, Any]) -> dict[str, Any]:
    data = ctx.json("GET", "/history", query=params)
    return normalize_page(data, _normalize_history)


def _normalize_history(item: dict[str, Any]) -> dict[str, Any]:
    track = item.get("track")
    if isinstance(track, dict):
        item["track"] = normalize_track(track)
    item["progress_sec"] = float(item.get("progress_sec") or 0)
    item["completed"] = bool(item.get("completed"))
    return item


def report_history(ctx: Context, body: dict[str, Any]) -> dict[str, Any]:
    track_ids = parse_ids(body.get("track_id"), "track_id")
    if not track_ids:
        raise ApiProblem(422, "请指定歌曲")
    payload: dict[str, Any] = {"track_id": track_ids[0]}
    progress = body.get("progress_sec")
    if progress not in (None, ""):
        payload["progress_sec"] = max(0.0, float(progress))
    duration = body.get("duration_sec")
    if duration not in (None, ""):
        payload["duration_sec"] = max(0.0, float(duration))
    if body.get("completed") is not None:
        payload["completed"] = bool(body.get("completed"))
    return ctx.json("POST", "/history", json_body=payload) or {}


def delete_history(ctx: Context, history_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/history/{history_id}") or {"deleted": history_id}


def clear_history(ctx: Context) -> dict[str, Any]:
    return ctx.json("DELETE", "/history") or {"deleted": 0}


def delete_album_history(ctx: Context, album_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/history/album/{album_id}") or {"deleted": album_id}


def last_album_history(ctx: Context, album_id: int) -> Any:
    data = ctx.json("GET", f"/history/album/{album_id}/last")
    return _normalize_history(data) if isinstance(data, dict) else None


def track_history(ctx: Context, track_id: int) -> Any:
    """单曲播放记录；无记录时后端 data 为 null。"""
    data = ctx.json("GET", f"/history/track/{track_id}")
    return _normalize_history(data) if isinstance(data, dict) else None
