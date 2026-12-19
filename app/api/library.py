"""曲库相关接口：搜索、专辑、艺人、歌曲、歌词。"""

from __future__ import annotations

from flask import Blueprint

from ..services import library, search
from .helpers import body, ctx, ok, query_params, require_login

bp = Blueprint("library", __name__)


# ------------------------------ 搜索 ------------------------------

@bp.get("/api/search")
def search_view():
    return ok(search.search(ctx(), query_params()))


# ------------------------------ 专辑 ------------------------------

@bp.get("/api/albums")
def list_albums():
    return ok(library.list_albums(ctx(), query_params()))


@bp.post("/api/albums")
def create_album():
    require_login()
    return ok(library.create_album(ctx(), body()))


@bp.get("/api/albums/mine")
def my_albums():
    require_login()
    return ok(library.my_albums(ctx(), query_params()))


@bp.get("/api/albums/recommendations")
def recommended_albums():
    return ok(library.recommended_albums(ctx(), query_params()))


@bp.get("/api/albums/<int:album_id>")
def album_detail(album_id: int):
    from flask import request

    count_view = request.args.get("count_view", "true").lower() != "false"
    return ok(library.album_detail(ctx(), album_id, count_view=count_view))


@bp.patch("/api/albums/<int:album_id>")
def update_album(album_id: int):
    require_login()
    return ok(library.update_album(ctx(), album_id, body()))


@bp.delete("/api/albums/<int:album_id>")
def delete_album(album_id: int):
    require_login()
    return ok(library.delete_album(ctx(), album_id))


@bp.post("/api/albums/<int:album_id>/tracks")
def create_track(album_id: int):
    require_login()
    return ok(library.create_track(ctx(), album_id, body()))


@bp.post("/api/albums/<int:album_id>/tracks/reorder")
def reorder_tracks(album_id: int):
    require_login()
    payload = body()
    return ok(library.reorder_tracks(ctx(), album_id, payload.get("track_ids")))


# ------------------------------ 艺人 ------------------------------

@bp.get("/api/artists")
def list_artists():
    return ok(library.list_artists(ctx(), query_params()))


@bp.post("/api/artists")
def create_artist():
    require_login()
    return ok(library.create_artist(ctx(), body()))


@bp.get("/api/artists/mine")
def my_artists():
    require_login()
    return ok(library.my_artists(ctx(), query_params()))


@bp.get("/api/artists/<int:artist_id>")
def artist_detail(artist_id: int):
    return ok(library.artist_detail(ctx(), artist_id))


@bp.get("/api/artists/<int:artist_id>/tracks")
def artist_tracks(artist_id: int):
    return ok(library.artist_tracks(ctx(), artist_id, query_params()))


@bp.patch("/api/artists/<int:artist_id>")
def update_artist(artist_id: int):
    require_login()
    return ok(library.update_artist(ctx(), artist_id, body()))


@bp.delete("/api/artists/<int:artist_id>")
def delete_artist(artist_id: int):
    require_login()
    return ok(library.delete_artist(ctx(), artist_id))


# ------------------------------ 歌曲 ------------------------------

@bp.get("/api/tracks")
def list_tracks():
    return ok(library.list_tracks(ctx(), query_params()))


@bp.get("/api/tracks/<int:track_id>")
def track_detail(track_id: int):
    return ok(library.track_detail(ctx(), track_id))


@bp.patch("/api/tracks/<int:track_id>")
def update_track(track_id: int):
    require_login()
    return ok(library.update_track(ctx(), track_id, body()))


@bp.delete("/api/tracks/<int:track_id>")
def delete_track(track_id: int):
    require_login()
    return ok(library.delete_track(ctx(), track_id))


# ------------------------------ 歌词 ------------------------------

@bp.get("/api/tracks/<int:track_id>/lyrics")
def get_lyrics(track_id: int):
    return ok(library.get_lyrics(ctx(), track_id))


@bp.put("/api/tracks/<int:track_id>/lyrics")
def save_lyrics(track_id: int):
    require_login()
    payload = body()
    return ok(library.save_lyrics(ctx(), track_id, payload.get("lyrics") or ""))


@bp.delete("/api/tracks/<int:track_id>/lyrics")
def delete_lyrics(track_id: int):
    require_login()
    return ok(library.delete_lyrics(ctx(), track_id))
