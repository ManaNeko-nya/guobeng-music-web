"""评论、收藏、播放历史接口。"""

from __future__ import annotations

from flask import Blueprint

from ..services import community
from .helpers import body, ctx, ok, query_params, require_login

bp = Blueprint("community", __name__)


# ------------------------------ 评论 ------------------------------

@bp.get("/api/tracks/<int:track_id>/comments")
def list_comments(track_id: int):
    return ok(community.list_comments(ctx(), track_id, query_params()))


@bp.post("/api/tracks/<int:track_id>/comments")
def create_comment(track_id: int):
    require_login()
    return ok(community.create_comment(ctx(), track_id, body()))


@bp.delete("/api/tracks/<int:track_id>/comments")
def clear_comments(track_id: int):
    require_login()
    return ok(community.clear_comments(ctx(), track_id))


@bp.delete("/api/comments/<int:comment_id>")
def delete_comment(comment_id: int):
    require_login()
    return ok(community.delete_comment(ctx(), comment_id))


# ------------------------------ 收藏列表 ------------------------------

@bp.get("/api/favorite-lists")
def list_favorite_lists():
    require_login()
    return ok(community.list_favorite_lists(ctx()))


@bp.post("/api/favorite-lists")
def create_favorite_list():
    require_login()
    return ok(community.create_favorite_list(ctx(), body().get("name")))


@bp.put("/api/favorite-lists/order")
def order_favorite_lists():
    require_login()
    return ok(community.order_favorite_lists(ctx(), body().get("list_ids")))


@bp.patch("/api/favorite-lists/<int:list_id>")
def rename_favorite_list(list_id: int):
    require_login()
    return ok(community.rename_favorite_list(ctx(), list_id, body().get("name")))


@bp.delete("/api/favorite-lists/<int:list_id>")
def delete_favorite_list(list_id: int):
    require_login()
    return ok(community.delete_favorite_list(ctx(), list_id))


@bp.put("/api/favorite-lists/<int:list_id>/order")
def order_favorite_tracks(list_id: int):
    require_login()
    return ok(community.order_favorite_tracks(ctx(), list_id, body().get("track_ids")))


# ------------------------------ 收藏 ------------------------------

@bp.get("/api/favorites")
def list_favorites():
    require_login()
    return ok(community.list_favorites(ctx(), query_params()))


@bp.post("/api/favorites")
def add_favorite():
    require_login()
    return ok(community.add_favorite(ctx(), body()))


@bp.patch("/api/favorites/<int:track_id>")
def update_favorite(track_id: int):
    require_login()
    return ok(community.update_favorite(ctx(), track_id, body()))


@bp.delete("/api/favorites/<int:track_id>")
def remove_favorite(track_id: int):
    require_login()
    return ok(community.remove_favorite(ctx(), track_id))


@bp.get("/api/favorites/check/<int:track_id>")
def check_favorite(track_id: int):
    require_login()
    return ok(community.check_favorite(ctx(), track_id))


@bp.get("/api/favorites/check-batch")
def check_favorites():
    require_login()
    from flask import request

    return ok(community.check_favorites(ctx(), request.args.get("track_ids")))


# ------------------------------ 播放历史 ------------------------------

@bp.get("/api/history")
def list_history():
    require_login()
    return ok(community.list_history(ctx(), query_params()))


@bp.post("/api/history")
def report_history():
    require_login()
    return ok(community.report_history(ctx(), body()))


@bp.delete("/api/history")
def clear_history():
    require_login()
    return ok(community.clear_history(ctx()))


@bp.delete("/api/history/album/<int:album_id>")
def delete_album_history(album_id: int):
    require_login()
    return ok(community.delete_album_history(ctx(), album_id))


@bp.get("/api/history/album/<int:album_id>/last")
def last_album_history(album_id: int):
    require_login()
    return ok(community.last_album_history(ctx(), album_id))


@bp.get("/api/history/track/<int:track_id>")
def track_history(track_id: int):
    require_login()
    return ok(community.track_history(ctx(), track_id))


@bp.delete("/api/history/<int:history_id>")
def delete_history(history_id: int):
    require_login()
    return ok(community.delete_history(ctx(), history_id))
