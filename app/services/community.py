"""社区：评论、收藏、播放历史。"""

from __future__ import annotations

from typing import Any

from ..errors import ApiProblem
from .base import Context
from .library import normalize_page, normalize_track

MAX_COMMENT = 1000
MAX_LIST_NAME = 64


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
    parent_id = body.get("parent_id")
    if parent_id not in (None, "", 0):
        payload["parent_id"] = int(parent_id)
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
    ids = _int_list(list_ids, "list_ids")
    if not ids:
        raise ApiProblem(422, "请提供完整的列表顺序")
    return ctx.json("PUT", "/favorite-lists/order", json_body={"list_ids": ids}) or {"ok": True}


def order_favorite_tracks(ctx: Context, list_id: int, track_ids: Any) -> dict[str, Any]:
    ids = _int_list(track_ids, "track_ids")
    if not ids:
        raise ApiProblem(422, "请提供完整的歌曲顺序")
    return ctx.json("PUT", f"/favorite-lists/{list_id}/order", json_body={"track_ids": ids}) or {"ok": True}


# ------------------------------ 收藏 ------------------------------

def list_favorites(ctx: Context, params: dict[str, Any]) -> dict[str, Any]:
    data = ctx.json("GET", "/favorites", query=params)
    return normalize_page(data, lambda item: item)


def add_favorite(ctx: Context, body: dict[str, Any]) -> dict[str, Any]:
    track_id = _int_list(body.get("track_id"), "track_id")
    if not track_id:
        raise ApiProblem(422, "请指定歌曲")
    list_ids = _int_list(body.get("list_ids"), "list_ids")
    if not list_ids:
        raise ApiProblem(422, "请至少选择一个收藏列表")
    payload: dict[str, Any] = {"track_id": track_id[0], "list_ids": list_ids}
    if body.get("collected_at"):
        payload["collected_at"] = body["collected_at"]
    return ctx.json("POST", "/favorites", json_body=payload) or {}


def update_favorite(ctx: Context, track_id: int, body: dict[str, Any]) -> dict[str, Any]:
    payload: dict[str, Any] = {}
    if "list_ids" in body:
        payload["list_ids"] = _int_list(body.get("list_ids"), "list_ids")
    if "collected_at" in body:
        payload["collected_at"] = body.get("collected_at")
    if not payload:
        raise ApiProblem(422, "没有需要更新的字段")
    return ctx.json("PATCH", f"/favorites/{track_id}", json_body=payload) or {}


def remove_favorite(ctx: Context, track_id: int) -> dict[str, Any]:
    return ctx.json("DELETE", f"/favorites/{track_id}") or {"deleted": track_id}


def check_favorites(ctx: Context, track_ids: Any) -> list[dict[str, Any]]:
    ids = _int_list(track_ids, "track_ids")
    if not ids:
        return []
    if len(ids) > 200:
        raise ApiProblem(422, "一次最多检查 200 首歌曲")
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
    track_ids = _int_list(body.get("track_id"), "track_id")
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
    return ctx.json("GET", f"/history/album/{album_id}/last")


def _int_list(value: Any, field: str) -> list[int]:
    if value in (None, "", []):
        return []
    if isinstance(value, str):
        parts = [part for part in value.replace(";", ",").split(",") if part.strip()]
    elif isinstance(value, (list, tuple)):
        parts = list(value)
    elif isinstance(value, int) and not isinstance(value, bool):
        parts = [value]
    else:
        raise ApiProblem(422, f"{field} 格式错误")
    result: list[int] = []
    for part in parts:
        try:
            number = int(part)
        except (TypeError, ValueError) as exc:
            raise ApiProblem(422, f"{field} 必须是整数") from exc
        if number > 0 and number not in result:
            result.append(number)
    return result
