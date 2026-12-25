"""本地模拟后端：按 Guobeng Music Server 0.2.15 契约提供最小可用实现。

只用于前端联调与自测，数据全部在内存里。
    python dev/mock_backend.py --port 8000
"""

from __future__ import annotations

import argparse
import base64
import json
import math
import re
import struct
import threading
import time
import uuid as uuidlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

SERVER_VERSION = "0.2.15"
ERROR_CODES = {
    400: "bad_request",
    401: "unauthorized",
    403: "forbidden",
    404: "not_found",
    405: "method_not_allowed",
    406: "not_acceptable",
    409: "conflict",
    416: "range_not_satisfiable",
    422: "validation_error",
    429: "rate_limited",
    500: "internal_error",
    502: "upstream_error",
    503: "service_unavailable",
    504: "request_timeout",
    507: "insufficient_storage",
}

USERS = {
    "root": {
        "id": "00000000-0000-0000-0000-000000000000",
        "username": "root",
        "nickname": "超级管理员",
        "avatar_url": None,
        "bio": "本地模拟 root",
        "role": "root",
        "active": True,
        "created_at": "2026-01-01T00:00:00",
        "last_login_at": None,
    },
    "admin": {
        "id": "11111111-1111-1111-1111-111111111111",
        "username": "admin",
        "nickname": "测试管理员",
        "avatar_url": None,
        "bio": "本地模拟账号",
        "role": "admin",
        "active": True,
        "created_at": "2026-01-01T00:00:00",
        "last_login_at": None,
    },
    "alice": {
        "id": "22222222-2222-2222-2222-222222222222",
        "username": "alice",
        "nickname": "普通用户",
        "avatar_url": None,
        "bio": None,
        "role": "user",
        "active": True,
        "created_at": "2026-02-01T00:00:00",
        "last_login_at": None,
    }
}

LOCK = threading.Lock()
SESSIONS: dict[str, dict] = {}
LISTS = [{"id": 1, "name": "默认列表", "count": 0, "position": 0}]
FAVORITES: dict[int, dict] = {}
HISTORY: dict[int, dict] = {}
COMMENTS: list[dict] = []

# 媒体空引用演示数据（2.14.0）：GET 扫描返回，DELETE 清空
MEDIA_ORPHANS: list[dict] = [
    {"url": "/media/covers/orphan-demo.jpg", "kind": "cover", "size": 20480,
     "exists": True, "registered": True},
    {"url": "/media/audio/orphan-missing.mp3", "kind": "audio", "size": 0,
     "exists": False, "registered": True},
]
MEDIA_DANGLING: list[str] = ["/media/audio/missing-track.wav"]


def list_first_cover(list_id: int) -> str:
    """歌单封面兜底：取该歌单第一首歌曲的专辑封面。"""
    entries = [f for f in FAVORITES.values() if list_id in (f.get("list_ids") or [])]
    entries.sort(key=lambda f: f.get("position") or 0)
    for entry in entries:
        track_obj = entry.get("track") or {}
        cover = (track_obj.get("album") or {}).get("cover_url")
        if cover:
            return cover
    return None


def decorate_list(item: dict) -> dict:
    item = dict(item)
    item["count"] = sum(1 for f in FAVORITES.values() if item["id"] in (f.get("list_ids") or []))
    item["cover_url"] = item.get("cover_url") or list_first_cover(item["id"])
    return item


def artist(aid: int, name: str, bio: str = "") -> dict:
    return {
        "id": aid,
        "name": name,
        "cover_url": None,
        "bio": bio,
        "album_count": 0,
        "track_count": 0,
        "created_at": "2026-01-01T00:00:00",
        "updated_at": "2026-01-01T00:00:00",
    }


def album(aid: int, title: str, artist_id: int, artists: list[dict], tags: list[str],
          album_type: str = "album", is_public: bool = True,
          release_date: str = "2026-03-01", score: float = 8.5) -> dict:
    return {
        "id": aid,
        "artist_id": artist_id,
        "title": title,
        "cover_url": None,
        "description": "",
        "album_type": album_type,
        "release_year": int(release_date[:4]),
        "release_date": release_date,
        "score": score,
        "tags": tags,
        "track_count": 0,
        "view_count": 128,
        "is_public": is_public,
        "created_at": "2026-01-02T00:00:00",
        "updated_at": "2026-02-01T00:00:00",
        "artist": artists[0],
        "artists": artists,
    }


def track(tid: int, album_obj: dict, title: str, tags: list[str], duration: float = 180.0,
          lyrics: str = "") -> dict:
    return {
        "id": tid,
        "album_id": album_obj["id"],
        "title": title,
        "order_index": tid % 10,
        "audio_url": "/media/audio/demo.wav",
        "file_size": 264644,
        "file_sha256": f"{tid:064x}",
        "duration_sec": duration,
        "has_lyrics": bool(lyrics),
        "comment_count": 0,
        "tags": tags,
        "artists": album_obj["artists"],
        "created_at": "2026-01-03T00:00:00",
        "updated_at": "2026-02-02T00:00:00",
        "lyrics": lyrics,
        "album": album_obj,
    }


A1 = artist(1, "星野结衣", "独立流行唱作人")
A2 = artist(2, "费玉清", "跨界歌手")
A3 = artist(3, "周杰伦", "流行")
ARTISTS = [A1, A2, A3]
ALBUMS = [
    album(1, "潮汐来信", 1, [A1], ["流行", "独立"], "album", True, "2026-03-01", 8.8),
    album(2, "夜航西飞", 1, [A1], ["op", "第2季", "番剧"], "ost", True, "2025-11-20", 9.1),
    album(3, "费式经典", 2, [A2], ["流行"], "compilation", True, "2024-06-01", 8.0),
    album(4, "两个人的房间", 1, [A1, A2], ["流行", "合作"], "ep", True, "2026-05-06", 7.9),
    album(5, "我的私藏", 1, [A1], ["private"], "album", False, "2026-01-01", 6.6),
]
LRC = "[ti:潮汐来信]\n[ar:星野结衣]\n[offset:+0]\n[00:01.00]海风穿过旧公寓的窗\n[00:06.00]你说要去更远的地方\n[00:12.00][00:24.00]潮水一遍遍退回岸边\n[00:20.00]像没说完的那句话"

TRACKS = [
    track(1, ALBUMS[0], "潮汐来信", ["op", "第2季"], 214.0, LRC),
    track(2, ALBUMS[0], "逆光", ["抒情"], 198.0),
    track(3, ALBUMS[0], "海边的旧唱片", [], 241.0),
    track(4, ALBUMS[1], "夜航西飞", ["op", "番剧"], 187.0),
    track(5, ALBUMS[1], "候鸟", ["op"], 205.0),
    track(6, ALBUMS[2], "只想一生跟你走", ["经典"], 263.0),
    track(7, ALBUMS[3], "两个人的房间", ["合作"], 176.0),
    track(8, ALBUMS[3], "晚风慢递", ["合作", "抒情"], 189.0),
    track(9, ALBUMS[4], "私藏曲目", [], 200.0),
    track(10, ALBUMS[2], "新歌快听", ["番剧", "op"], 176.0),
]
for item in ALBUMS:
    item["track_count"] = len([t for t in TRACKS if t["album_id"] == item["id"]])
for item in ARTISTS:
    item["album_count"] = len([a for a in ALBUMS if item in a["artists"]])
    item["track_count"] = len([t for t in TRACKS if item in t["artists"]])
for item in ALBUMS:
    item["albums"] = []
ARTIST_MAP = {a["id"]: a for a in ARTISTS}
ALBUM_MAP = {a["id"]: a for a in ALBUMS}
TRACK_MAP = {t["id"]: t for t in TRACKS}


def paginate(items, query, *, cursor=True):
    """解析 page/page_size 与可选 cursor；非法返回 None（由路由回 422）。"""
    try:
        page_no = int(query.get("page", 1) or 1)
        page_size = int(query.get("page_size", 20) or 20)
    except (TypeError, ValueError):
        return None
    if page_no < 1 or page_no > 10000 or page_size < 1 or page_size > 100:
        return None
    raw_cursor = query.get("cursor") if cursor else None
    try:
        if cursor and raw_cursor not in (None, ""):
            return page(items, page_size=page_size, cursor=raw_cursor)
        return page(items, page_no, page_size)
    except ValueError:
        return None


def wav_bytes(seconds: float = 2.0, rate: int = 8000) -> bytes:
    frames = int(rate * seconds)
    data = b"".join(
        struct.pack("<h", int(12000 * math.sin(2 * math.pi * 440 * i / rate))) for i in range(frames)
    )
    header = b"RIFF" + struct.pack("<I", 36 + len(data)) + b"WAVEfmt "
    header += struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16)
    header += b"data" + struct.pack("<I", len(data))
    return header + data


WAV = wav_bytes()
PNG_1X1 = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)
IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp")


def ok(data=None, message="ok"):
    return {"code": 0, "message": message, "data": data}


def fail(code, message, data=None, error=None, headers=None):
    payload = {
        "code": code,
        "error": error or ERROR_CODES.get(code, "error"),
        "message": message,
        "data": data,
        "request_id": uuidlib.uuid4().hex,
    }
    if headers:
        payload["_headers"] = headers
    return payload


def validation(message, field):
    return fail(422, message, {"errors": [{"field": field, "message": message}]})


def page(items, page_no=1, page_size=20, *, cursor=None, total=None, next_cursor=True):
    total = len(items) if total is None else total
    if cursor is not None:
        try:
            start = int(cursor)
        except (TypeError, ValueError):
            raise ValueError("cursor 非法")
        if start < 0:
            raise ValueError("cursor 非法")
        chunk = items[start:start + page_size]
        end = start + len(chunk)
        return {
            "items": chunk,
            "total": total,
            "page": start // page_size + 1 if page_size else 1,
            "page_size": page_size,
            "total_pages": max(1, math.ceil(total / page_size)) if page_size else 1,
            "next_cursor": str(end) if next_cursor and end < total else None,
        }
    start = (page_no - 1) * page_size
    end = start + page_size
    return {
        "items": items[start:end],
        "total": total,
        "page": page_no,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)) if page_size else 1,
        "next_cursor": str(end) if next_cursor and end < total else None,
    }


def token():
    return uuidlib.uuid4().hex


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_args):
        pass

    # ------------------------------ 工具 ------------------------------

    def send_json(self, payload, status=200):
        if isinstance(payload, dict):
            extra = payload.pop("_headers", None) or {}
            request_id = payload.get("request_id") or uuidlib.uuid4().hex
        else:
            extra = {}
            request_id = uuidlib.uuid4().hex
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-API-Version", "v1")
        self.send_header("X-Request-ID", request_id)
        for key, value in extra.items():
            self.send_header(key, str(value))
        self.end_headers()
        self.wfile.write(body)

    def paginate_or_fail(self, items, query, *, cursor=True):
        result = paginate(items, query, cursor=cursor)
        if result is None:
            self.send_json(validation("分页参数非法", "query.cursor"), 422)
            return None
        return result

    def send_media(self, content: bytes, content_type: str, status: int = 200,
                   headers: dict | None = None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("X-API-Version", "v1")
        self.send_header("X-Request-ID", uuidlib.uuid4().hex)
        for key, value in (headers or {}).items():
            self.send_header(key, str(value))
        self.end_headers()
        self.wfile.write(content)

    def read_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        if not raw:
            return {}
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return {}

    def bearer(self):
        header = self.headers.get("Authorization") or ""
        if header.startswith("Bearer "):
            return header[7:].strip()
        return None

    def current_user(self):
        value = self.bearer()
        if not value:
            return None
        with LOCK:
            entry = SESSIONS.get(value)
        if not entry:
            return None
        return USERS.get(entry["username"])

    # ------------------------------ 路由 ------------------------------

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        query = {k: v[0] for k, v in parse_qs(parsed.query).items()}

        if path == "/healthz":
            self.send_json(ok({"status": "running"}))
            return

        if path == "/health":
            auth_header = self.headers.get("Authorization")
            user = None
            if auth_header:
                user = self.current_user()
                if not user:
                    self.send_json(fail(401, "令牌无效或已过期"), 401)
                    return
            if user and user.get("role") in ("admin", "root"):
                self.send_json(ok({
                    "status": "running",
                    "version": SERVER_VERSION,
                    "debug": False,
                    "stats": {"artists": len(ARTISTS), "albums": len(ALBUMS),
                              "tracks": len(TRACKS), "users": len(USERS)},
                }))
            else:
                self.send_json(ok({"status": "running"}))
            return

        if path.startswith("/media/"):
            is_image = path.lower().endswith(IMAGE_EXTS)
            content = PNG_1X1 if is_image else WAV
            ctype = "image/png" if is_image else "audio/wav"
            range_header = self.headers.get("Range")
            if range_header and range_header.startswith("bytes="):
                spec = range_header.split("=", 1)[1]
                start_text, _, end_text = spec.partition("-")
                try:
                    start = int(start_text or 0)
                    end = int(end_text) if end_text else len(content) - 1
                except ValueError:
                    start, end = -1, -1
                if start < 0 or start >= len(content):
                    self.send_json(
                        fail(416, "请求范围不可满足",
                             headers={"Content-Range": "bytes */" + str(len(content))}),
                        416,
                    )
                    return
                end = min(end, len(content) - 1)
                chunk = content[start:end + 1]
                self.send_media(chunk, ctype, 206, {
                    "Content-Range": "bytes " + str(start) + "-" + str(end) + "/" + str(len(content)),
                    "Accept-Ranges": "bytes",
                })
                return
            self.send_media(content, ctype, 200, {"Accept-Ranges": "bytes"})
            return

        if not path.startswith("/api/v1/"):
            self.send_json(fail(404, "接口不存在"), 404)
            return

        rest = path[len("/api/v1"):]
        me = self.current_user()
        admin = bool(me and me.get("role") in ("admin", "root"))

        if rest == "/users/me":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            self.send_json(ok(me))
            return
        if rest == "/users":
            if not me or me.get("role") != "root":
                self.send_json(fail(403 if me else 401, "需要 root 权限"), 403 if me else 401)
                return
            q = str(query.get("q", "") or "").lower()
            items = [u for u in USERS.values()
                     if not q or q in u["username"].lower() or q in (u.get("nickname") or "").lower()]
            data = self.paginate_or_fail(items, query)
            if data is not None:
                self.send_json(ok(data))
            return
        if rest.startswith("/users/"):
            for user in USERS.values():
                if user["id"] == rest.split("/")[-1]:
                    self.send_json(ok(user))
                    return
            self.send_json(fail(404, "用户不存在"), 404)
            return

        if rest == "/albums":
            items = list(ALBUMS) if admin else [a for a in ALBUMS if a["is_public"]]
            data = self.paginate_or_fail(self.filter_albums(items, query), query)
            if data is not None:
                self.send_json(ok(data))
            return
        if rest == "/albums/recommendations":
            try:
                limit = int(query.get("limit", 12) or 12)
            except ValueError:
                limit = 12
            limit = min(50, max(1, limit))
            exclude = set()
            for part in (query.get("exclude") or "").split(","):
                if part.strip().isdigit():
                    exclude.add(int(part.strip()))
            items = [a for a in ALBUMS if a["is_public"] and a["id"] not in exclude]
            self.send_json(ok(items[:limit]))
            return

        match = re.fullmatch(r"/albums/(\d+)", rest)
        if match:
            item = ALBUM_MAP.get(int(match.group(1)))
            if not item or (not item["is_public"] and not admin):
                self.send_json(fail(404, "专辑不存在"), 404)
                return
            payload = dict(item)
            payload["tracks"] = [t for t in TRACKS if t["album_id"] == item["id"]]
            self.send_json(ok(payload))
            return

        match = re.fullmatch(r"/albums/(\d+)/tracks", rest)
        if match:
            item = ALBUM_MAP.get(int(match.group(1)))
            if not item or (not item["is_public"] and not admin):
                self.send_json(fail(404, "专辑不存在"), 404)
                return
            items = [t for t in TRACKS if t["album_id"] == item["id"]]
            self.send_json(ok(items))
            return

        if rest == "/artists":
            data = self.paginate_or_fail(self.filter_artists(ARTISTS, query), query)
            if data is not None:
                self.send_json(ok(data))
            return

        match = re.fullmatch(r"/artists/(\d+)", rest)
        if match:
            item = ARTIST_MAP.get(int(match.group(1)))
            if not item:
                self.send_json(fail(404, "艺人不存在"), 404)
                return
            payload = dict(item)
            payload["albums"] = [a for a in ALBUMS
                                 if item in a["artists"] and (a["is_public"] or admin)]
            self.send_json(ok(payload))
            return

        match = re.fullmatch(r"/artists/(\d+)/tracks", rest)
        if match:
            aid = int(match.group(1))
            items = [t for t in TRACKS
                     if any(a["id"] == aid for a in t["artists"])
                     and (t["album"]["is_public"] or admin)]
            data = self.paginate_or_fail(items, query, cursor=False)
            if data is not None:
                self.send_json(ok(data))
            return

        if rest == "/tracks":
            items = [t for t in TRACKS if t["album"]["is_public"] or admin]
            keyword = (query.get("q") or "").strip().lower()
            field = query.get("field") or "title"
            if keyword:
                if field == "tag":
                    items = [t for t in items
                             if any(keyword in tag.lower() for tag in t["tags"]) or
                             any(keyword in tag.lower() for tag in t["album"]["tags"])]
                else:
                    items = [t for t in items if keyword in t["title"].lower() or
                             any(keyword in tag.lower() for tag in t["tags"])]
            album_id = query.get("album_id")
            if album_id and str(album_id).isdigit():
                items = [t for t in items if t["album_id"] == int(album_id)]
            artist_id = query.get("artist_id")
            if artist_id and str(artist_id).isdigit():
                items = [t for t in items
                         if any(a["id"] == int(artist_id) for a in t["artists"])]
            sha = (query.get("sha256") or "").strip().lower()
            if sha:
                items = [t for t in items if t.get("file_sha256") == sha]
            sort = query.get("sort") or "created_at"
            if sort == "title":
                items.sort(key=lambda t: t["title"])
            elif sort == "release":
                items.sort(key=lambda t: (t["album"].get("release_date") or ""), reverse=True)
            else:
                items.sort(key=lambda t: t["created_at"], reverse=True)
            data = self.paginate_or_fail(items, query)
            if data is not None:
                self.send_json(ok(data))
            return

        match = re.fullmatch(r"/tracks/(\d+)", rest)
        if match:
            item = TRACK_MAP.get(int(match.group(1)))
            if not item or (not item["album"]["is_public"] and not admin):
                self.send_json(fail(404, "歌曲不存在"), 404)
                return
            self.send_json(ok(item))
            return

        match = re.fullmatch(r"/tracks/(\d+)/lyrics", rest)
        if match:
            item = TRACK_MAP.get(int(match.group(1)))
            if not item:
                self.send_json(fail(404, "歌曲不存在"), 404)
                return
            self.send_json(ok({"track_id": item["id"], "lyrics": item["lyrics"],
                               "updated_at": item["updated_at"]}))
            return

        match = re.fullmatch(r"/tracks/(\d+)/comments", rest)
        if match:
            tid = int(match.group(1))
            items = [c for c in COMMENTS if c["track_id"] == tid and c.get("parent_id") is None]
            sort = query.get("sort") or "recommended"
            if sort == "time":
                if query.get("cursor") not in (None, ""):
                    data = self.paginate_or_fail(items, query)
                    if data is not None:
                        self.send_json(ok(data))
                    return
                items.sort(key=lambda c: (c["created_at"], c["id"]))
            data = self.paginate_or_fail(items, query, cursor=False)
            if data is not None:
                self.send_json(ok(data))
            return

        if rest == "/search":
            scope = query.get("scope", "track")
            if scope not in ("track", "album", "artist"):
                self.send_json(validation("scope 只能是 track / album / artist", "query.scope"), 422)
                return
            keyword = (query.get("q") or "").strip().lower()
            if query.get("cursor") not in (None, ""):
                self.send_json(validation("cursor 不受支持", "query.cursor"), 422)
                return
            if scope == "album":
                items = self.filter_albums(
                    list(ALBUMS) if admin else [a for a in ALBUMS if a["is_public"]], query)
            elif scope == "artist":
                items = self.filter_artists(ARTISTS, query)
            else:
                items = [t for t in TRACKS if t["album"]["is_public"] or admin]
                if keyword:
                    items = [t for t in items if keyword in t["title"].lower() or
                             any(keyword in tag.lower() for tag in t["tags"]) or
                             keyword in t["album"]["title"].lower()]
            data = self.paginate_or_fail(items, query, cursor=False)
            if data is not None:
                self.send_json(ok(data))
            return

        if rest == "/favorite-lists":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            self.send_json(ok([decorate_list(item) for item in LISTS]))
            return

        if rest == "/favorites":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            items = [dict(f) for f in FAVORITES.values()]
            list_id = query.get("list_id")
            if list_id:
                wanted = int(list_id)
                items = [f for f in items if wanted in (f.get("list_ids") or [])]
                items.sort(key=lambda f: f.get("position") or 0)
            else:
                items.sort(key=lambda f: f.get("collected_at") or "", reverse=True)
            data = self.paginate_or_fail(items, query)
            if data is not None:
                self.send_json(ok(data))
            return

        if rest == "/media/orphans":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            if me.get("role") not in ("admin", "root"):
                self.send_json(fail(403, "仅管理员可以执行该操作"), 403)
                return
            items = [dict(item) for item in MEDIA_ORPHANS]
            self.send_json(ok({
                "items": items,
                "total": len(items),
                "total_size": sum(item["size"] for item in items if item.get("exists")),
                "dangling": list(MEDIA_DANGLING),
            }))
            return

        if rest == "/favorites/check-batch":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            raw = (query.get("track_ids") or "").strip()
            ids = []
            if raw:
                for part in raw.split(","):
                    text = part.strip()
                    if not text.isdigit() or int(text) < 1:
                        self.send_json(validation("包含非法歌曲 ID：" + text, "track_ids"), 422)
                        return
                    ids.append(int(text))
                    if len(ids) > 200:
                        self.send_json(validation("一次最多查询 200 个歌曲 ID", "track_ids"), 422)
                        return
            self.send_json(ok([self.favorite_check(i) for i in ids]))
            return

        match = re.fullmatch(r"/favorites/check/(\d+)", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            self.send_json(ok(self.favorite_check(int(match.group(1)))))
            return

        if rest == "/history":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            items = [dict(h) for h in HISTORY.values()]
            items.sort(key=lambda h: h.get("updated_at") or "", reverse=True)
            data = self.paginate_or_fail(items, query)
            if data is not None:
                self.send_json(ok(data))
            return

        match = re.fullmatch(r"/history/track/(\d+)", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            item = HISTORY.get(int(match.group(1)))
            self.send_json(ok(dict(item) if item else None))
            return

        match = re.fullmatch(r"/history/album/(\d+)/last", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            aid = int(match.group(1))
            matches = [h for h in HISTORY.values()
                       if (h.get("track") or {}).get("album_id") == aid]
            matches.sort(key=lambda h: h.get("updated_at") or "", reverse=True)
            self.send_json(ok(dict(matches[0]) if matches else None))
            return

        self.send_json(fail(404, "接口不存在"), 404)

    def favorite_check(self, track_id: int) -> dict:
        entry = FAVORITES.get(track_id)
        return {
            "track_id": track_id,
            "favorited": bool(entry),
            "list_ids": list((entry or {}).get("list_ids") or []),
            "collected_at": (entry or {}).get("collected_at"),
        }

    def do_POST(self):
        parsed = urlparse(self.path)
        rest = parsed.path[len("/api/v1"):] if parsed.path.startswith("/api/v1") else parsed.path
        body = self.read_body()
        me = self.current_user()

        if rest == "/auth/login":
            account = str(body.get("account") or "")
            password = str(body.get("password") or "")
            user = USERS.get(account)
            if not user or password != "test":
                self.send_json(fail(401, "账号或密码不正确"), 401)
                return
            user["last_login_at"] = time.strftime("%Y-%m-%dT%H:%M:%S")
            access = token()
            refresh = token()
            with LOCK:
                SESSIONS[access] = {"username": account, "refresh": refresh}
                SESSIONS[refresh] = {"username": account, "refresh": refresh, "kind": "refresh"}
            self.send_json(ok({"user": user, "tokens": {
                "access_token": access, "refresh_token": refresh,
                "token_type": "bearer", "expires_in": 1800, "refresh_expires_in": 604800}}))
            return

        if rest in ("/auth/logout", "/auth/logout-all"):
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            revoked = 0
            with LOCK:
                targets = [key for key, entry in SESSIONS.items() if entry["username"] == me["username"]]
                if rest == "/auth/logout":
                    refresh = str(body.get("refresh_token") or "")
                    if refresh:
                        targets = [refresh] if refresh in SESSIONS else []
                    else:
                        targets = targets
                for key in targets:
                    SESSIONS.pop(key, None)
                    revoked += 1
            self.send_json(ok({"revoked": revoked}))
            return

        if rest == "/auth/register":
            username = str(body.get("username") or "")
            if username in USERS:
                self.send_json(fail(409, "用户名已存在"), 409)
                return
            user = {"id": str(uuidlib.uuid4()), "username": username,
                    "nickname": body.get("nickname") or username, "avatar_url": None,
                    "bio": None, "role": "user", "active": True,
                    "created_at": "2026-06-01T00:00:00", "last_login_at": None}
            USERS[username] = user
            access, refresh = token(), token()
            with LOCK:
                SESSIONS[access] = {"username": username, "refresh": refresh}
            self.send_json(ok({"user": user, "tokens": {
                "access_token": access, "refresh_token": refresh,
                "token_type": "bearer", "expires_in": 1800, "refresh_expires_in": 604800}}))
            return

        if rest == "/auth/refresh":
            value = str(body.get("refresh_token") or "")
            with LOCK:
                entry = SESSIONS.get(value)
            if not entry:
                self.send_json(fail(401, "刷新令牌无效"), 401)
                return
            access, refresh = token(), token()
            with LOCK:
                SESSIONS.pop(value, None)
                SESSIONS[access] = {"username": entry["username"], "refresh": refresh}
            self.send_json(ok({"access_token": access, "refresh_token": refresh,
                               "token_type": "bearer", "expires_in": 1800,
                               "refresh_expires_in": 604800}))
            return

        if rest == "/users/me/password":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            if str(body.get("old_password") or "") != "test":
                self.send_json(fail(400, "原密码不正确"), 400)
                return
            with LOCK:
                for key in [k for k, v in SESSIONS.items() if v["username"] == me["username"]]:
                    SESSIONS.pop(key, None)
            self.send_json(ok({"changed": True}))
            return

        if rest == "/favorites":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            tid = int(body.get("track_id") or 0)
            list_ids = [int(x) for x in (body.get("list_ids") or [])]
            if not list_ids:
                self.send_json(validation("至少选择一个收藏列表", "body.list_ids"), 422)
                return
            position = min([f.get("position") or 0 for f in FAVORITES.values()] + [0]) - 1
            FAVORITES[tid] = {"id": tid, "track_id": tid,
                              "created_at": "2026-06-01T00:00:00",
                              "collected_at": body.get("collected_at") or "2026-06-01T00:00:00",
                              "list_ids": list_ids,
                              "position": position,
                              "track": TRACK_MAP.get(tid)}
            self.send_json(ok(FAVORITES[tid]))
            return

        if rest == "/favorite-lists":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            name = str(body.get("name") or "").strip()
            if not name:
                self.send_json(validation("列表名称不能为空", "body.name"), 422)
                return
            if any(item["name"] == name for item in LISTS):
                self.send_json(fail(409, "已有同名列表"), 409)
                return
            item = {"id": max([l["id"] for l in LISTS] + [0]) + 1, "name": name,
                    "count": 0, "position": len(LISTS)}
            LISTS.append(item)
            self.send_json(ok(decorate_list(item)))
            return

        if rest == "/history":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            tid = int(body.get("track_id") or 0)
            existing = HISTORY.get(tid)
            progress = max(0.0, float(body.get("progress_sec") or 0))
            duration = max(float(body.get("duration_sec") or 0),
                           float((existing or {}).get("duration_sec") or 0))
            if "completed" in body and body.get("completed") is not None:
                completed = bool(body.get("completed"))
            else:
                completed = duration > 0 and progress >= duration * 0.95
            item = {"id": tid, "track_id": tid, "progress_sec": progress,
                    "duration_sec": duration, "completed": completed,
                    "updated_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                    "track": TRACK_MAP.get(tid)}
            HISTORY[tid] = item
            self.send_json(ok(item))
            return

        match = re.fullmatch(r"/tracks/(\d+)/comments", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            tid = int(match.group(1))
            content = str(body.get("content") or "").strip()
            if not content or len(content) > 1000:
                self.send_json(validation("评论内容需为 1-1000 个字符", "body.content"), 422)
                return
            comment = {"id": int(time.time() * 1000 % 1000000), "track_id": tid,
                       "parent_id": body.get("parent_id"), "content": content,
                       "created_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                       "author": me["nickname"], "author_id": me["id"],
                       "author_avatar": me.get("avatar_url"), "source": None,
                       "replies": []}
            if comment["parent_id"]:
                parent_id = int(comment["parent_id"])
                parent = next((c for c in COMMENTS
                               if c["id"] == parent_id and c["track_id"] == tid), None)
                if parent:
                    comment["parent_id"] = parent["id"]
                    parent["replies"].append(comment)
                    COMMENTS.append(comment)
                else:
                    self.send_json(fail(404, "主楼评论不存在"), 404)
                    return
            else:
                COMMENTS.append(comment)
            track_item = TRACK_MAP.get(tid)
            if track_item:
                track_item["comment_count"] = len(
                    [c for c in COMMENTS if c["track_id"] == tid and not c.get("parent_id")])
            self.send_json(ok({k: v for k, v in comment.items() if k != "replies"} | {"replies": []}))
            return

        match = re.fullmatch(r"/tracks/(\d+)/audio-link", rest)
        if match:
            tid = int(match.group(1))
            item = TRACK_MAP.get(tid)
            admin = bool(me and me.get("role") in ("admin", "root"))
            if not item or (not item["album"]["is_public"] and not admin):
                self.send_json(fail(404, "音频不存在"), 404)
                return
            audio_url = item["audio_url"]
            if audio_url.startswith("http://") or audio_url.startswith("https://"):
                self.send_json(ok({"url": audio_url, "expires_in": 0}))
                return
            duration = float(item.get("duration_sec") or 0)
            expires_in = math.ceil(duration) + 300 if duration > 0 else 600
            self.send_json(ok({"url": audio_url + "?exp=1&sig=x", "expires_in": expires_in}))
            return

        if rest == "/media/link":
            path = str(body.get("path") or "").strip()
            if not path.startswith("/media/") or ".." in path or "?" in path or "#" in path:
                self.send_json(validation("不是合法的媒体路径", "body.path"), 422)
                return
            self.send_json(ok({"url": path + "?exp=1&sig=x", "expires_in": 600}))
            return

        self.send_json(fail(404, "接口不存在"), 404)

    def do_DELETE(self):
        parsed = urlparse(self.path)
        rest = parsed.path[len("/api/v1"):] if parsed.path.startswith("/api/v1") else parsed.path
        me = self.current_user()
        if rest == "/media/orphans":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            if me.get("role") not in ("admin", "root"):
                self.send_json(fail(403, "仅管理员可以执行该操作"), 403)
                return
            files = sum(1 for item in MEDIA_ORPHANS if item.get("exists"))
            freed = sum(item.get("size", 0) for item in MEDIA_ORPHANS if item.get("exists"))
            records = sum(1 for item in MEDIA_ORPHANS if item.get("registered"))
            MEDIA_ORPHANS.clear()
            self.send_json(ok({"deleted_files": files, "deleted_records": records,
                               "freed_bytes": freed, "failed": []}))
            return
        if rest == "/favorites" or rest.startswith("/favorites/"):
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            tid = int(rest.rsplit("/", 1)[-1])
            FAVORITES.pop(tid, None)
            self.send_json(ok({"deleted": tid}))
            return
        match = re.fullmatch(r"/favorite-lists/(\d+)", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            lid = int(match.group(1))
            target = next((item for item in LISTS if item["id"] == lid), None)
            if not target:
                self.send_json(fail(404, "收藏列表不存在"), 404)
                return
            LISTS.remove(target)
            for fid in list(FAVORITES):
                entry = FAVORITES[fid]
                entry["list_ids"] = [x for x in (entry.get("list_ids") or []) if x != lid]
                if not entry["list_ids"]:
                    FAVORITES.pop(fid, None)
            self.send_json(ok({"deleted": lid}))
            return
        if rest == "/history":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            HISTORY.clear()
            self.send_json(ok({"deleted": 0}))
            return
        match = re.fullmatch(r"/history/album/(\d+)", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            aid = int(match.group(1))
            for tid in list(HISTORY):
                if (HISTORY[tid].get("track") or {}).get("album_id") == aid:
                    HISTORY.pop(tid, None)
            self.send_json(ok({"deleted": 0}))
            return
        match = re.fullmatch(r"/history/(\d+)", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            hid = int(match.group(1))
            HISTORY.pop(hid, None)
            self.send_json(ok({"deleted": hid}))
            return
        match = re.fullmatch(r"/tracks/(\d+)/comments", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            if me.get("role") not in ("admin", "root"):
                self.send_json(fail(403, "仅管理员可以执行该操作"), 403)
                return
            tid = int(match.group(1))
            before = len(COMMENTS)
            COMMENTS[:] = [c for c in COMMENTS if c["track_id"] != tid]
            if tid in TRACK_MAP:
                TRACK_MAP[tid]["comment_count"] = 0
            self.send_json(ok({"deleted": before - len(COMMENTS)}))
            return
        match = re.fullmatch(r"/comments/(\d+)", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            cid = int(match.group(1))
            target = next((c for c in COMMENTS if c["id"] == cid), None)
            if not target:
                self.send_json(fail(404, "评论不存在"), 404)
                return
            if target.get("author_id") != me["id"] and me.get("role") not in ("admin", "root"):
                self.send_json(fail(403, "只能删除自己的评论"), 403)
                return
            COMMENTS[:] = [c for c in COMMENTS
                           if c["id"] != cid and c.get("parent_id") != cid]
            self.send_json(ok({"deleted": cid}))
            return
        match = re.fullmatch(r"/albums/(\d+)", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            if me.get("role") not in ("admin", "root"):
                self.send_json(fail(403, "仅管理员可以执行该操作"), 403)
                return
            aid = int(match.group(1))
            item = ALBUM_MAP.get(aid)
            if not item:
                self.send_json(fail(404, "专辑不存在"), 404)
                return
            if any(t["album_id"] == aid for t in TRACKS):
                self.send_json(fail(409, "专辑下仍有歌曲"), 409)
                return
            ALBUMS.remove(item)
            ALBUM_MAP.pop(aid, None)
            self.send_json(ok({"deleted": aid}))
            return
        match = re.fullmatch(r"/artists/(\d+)", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            if me.get("role") not in ("admin", "root"):
                self.send_json(fail(403, "仅管理员可以执行该操作"), 403)
                return
            aid = int(match.group(1))
            item = ARTIST_MAP.get(aid)
            if not item:
                self.send_json(fail(404, "艺人不存在"), 404)
                return
            if any(a["artist_id"] == aid for a in ALBUMS):
                self.send_json(fail(409, "仍有专辑以该艺人为主艺人"), 409)
                return
            ARTISTS.remove(item)
            ARTIST_MAP.pop(aid, None)
            self.send_json(ok({"deleted": aid}))
            return
        match = re.fullmatch(r"/tracks/(\d+)", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            if me.get("role") not in ("admin", "root"):
                self.send_json(fail(403, "仅管理员可以执行该操作"), 403)
                return
            tid = int(match.group(1))
            item = TRACK_MAP.get(tid)
            if not item:
                self.send_json(fail(404, "歌曲不存在"), 404)
                return
            TRACKS.remove(item)
            TRACK_MAP.pop(tid, None)
            FAVORITES.pop(tid, None)
            HISTORY.pop(tid, None)
            COMMENTS[:] = [c for c in COMMENTS if c["track_id"] != tid]
            self.send_json(ok({"deleted": tid}))
            return
        match = re.fullmatch(r"/users/([^/]+)", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            if me.get("role") != "root":
                self.send_json(fail(403, "需要 root 权限"), 403)
                return
            target = next((u for u in USERS.values() if u["id"] == match.group(1)), None)
            if not target:
                self.send_json(fail(404, "用户不存在"), 404)
                return
            if target.get("role") == "root":
                self.send_json(fail(403, "不能删除 root 账户"), 403)
                return
            del USERS[target["username"]]
            self.send_json(ok({"deleted": target["id"]}))
            return
        self.send_json(fail(404, "接口不存在"), 404)

    def do_PATCH(self):
        parsed = urlparse(self.path)
        rest = parsed.path[len("/api/v1"):] if parsed.path.startswith("/api/v1") else parsed.path
        body = self.read_body()
        me = self.current_user()
        if not me:
            self.send_json(fail(401, "未登录"), 401)
            return
        if rest == "/users/me":
            for key in ("nickname", "bio", "avatar_url"):
                if key in body:
                    me[key] = body[key]
            self.send_json(ok(me))
            return
        match = re.fullmatch(r"/users/([^/]+)", rest)
        if match:
            if me.get("role") != "root":
                self.send_json(fail(403, "需要 root 权限"), 403)
                return
            target = next((u for u in USERS.values() if u["id"] == match.group(1)), None)
            if not target:
                self.send_json(fail(404, "用户不存在"), 404)
                return
            role = str(body.get("role") or "")
            if role not in ("user", "admin"):
                self.send_json(fail(422, "role 只能是 user 或 admin"), 422)
                return
            if target.get("role") == "root":
                self.send_json(fail(403, "不能修改 root 账户的角色"), 403)
                return
            target["role"] = role
            self.send_json(ok(target))
            return
        match = re.fullmatch(r"/albums/(\d+)", rest)
        if match:
            if me.get("role") not in ("admin", "root"):
                self.send_json(fail(403, "仅管理员可以执行该操作"), 403)
                return
            item = ALBUM_MAP.get(int(match.group(1)))
            if not item:
                self.send_json(fail(404, "专辑不存在"), 404)
                return
            allowed = ("title", "description", "cover_url", "score", "release_date",
                       "release_year", "album_type", "is_public")
            if not any(key in body for key in allowed + ("tags", "artist_ids")):
                self.send_json(validation("没有需要更新的字段", "body"), 422)
                return
            if "title" in body and not str(body.get("title") or "").strip():
                self.send_json(fail(400, "专辑名称不能为空"), 400)
                return
            for key in allowed:
                if key in body:
                    item[key] = body[key]
            if "tags" in body:
                item["tags"] = body["tags"] or []
            if "artist_ids" in body:
                ids = body.get("artist_ids") or []
                picked = [ARTIST_MAP[i] for i in ids if i in ARTIST_MAP]
                if not picked:
                    self.send_json(validation("artist_ids 至少一位", "body.artist_ids"), 422)
                    return
                item["artists"] = picked
                item["artist_id"] = picked[0]["id"]
                item["artist"] = picked[0]
            self.send_json(ok(item))
            return
        match = re.fullmatch(r"/tracks/(\d+)", rest)
        if match:
            if me.get("role") not in ("admin", "root"):
                self.send_json(fail(403, "仅管理员可以执行该操作"), 403)
                return
            item = TRACK_MAP.get(int(match.group(1)))
            if not item:
                self.send_json(fail(404, "歌曲不存在"), 404)
                return
            for key in ("title", "duration_sec", "order_index"):
                if key in body:
                    item[key] = body[key]
            if "tags" in body:
                item["tags"] = body["tags"] or []
            if "artist_ids" in body:
                picked = [ARTIST_MAP[i] for i in (body.get("artist_ids") or []) if i in ARTIST_MAP]
                if not picked:
                    self.send_json(validation("artist_ids 至少一位", "body.artist_ids"), 422)
                    return
                item["artists"] = picked
            if "album_id" in body:
                target = ALBUM_MAP.get(int(body.get("album_id") or 0))
                if not target:
                    self.send_json(fail(404, "目标专辑不存在"), 404)
                    return
                item["album_id"] = target["id"]
                item["album"] = target
            self.send_json(ok(item))
            return
        match = re.fullmatch(r"/favorite-lists/(\d+)", rest)
        if match:
            item = next((l for l in LISTS if l["id"] == int(match.group(1))), None)
            if not item:
                self.send_json(fail(404, "收藏列表不存在"), 404)
                return
            name = str(body.get("name") or "").strip()
            if not name:
                self.send_json(validation("列表名称不能为空", "body.name"), 422)
                return
            item["name"] = name
            self.send_json(ok(decorate_list(item)))
            return
        match = re.fullmatch(r"/favorites/(\d+)", rest)
        if match:
            fid = int(match.group(1))
            entry = FAVORITES.get(fid)
            if not entry:
                self.send_json(fail(404, "收藏不存在"), 404)
                return
            if "list_ids" in body:
                list_ids = [int(x) for x in (body.get("list_ids") or [])]
                if not list_ids:
                    self.send_json(validation("至少选择一个收藏列表", "body.list_ids"), 422)
                    return
                entry["list_ids"] = list_ids
            if "collected_at" in body:
                entry["collected_at"] = body["collected_at"]
            self.send_json(ok(entry))
            return
        self.send_json(fail(404, "接口不存在"), 404)

    def do_PUT(self):
        parsed = urlparse(self.path)
        rest = parsed.path[len("/api/v1"):] if parsed.path.startswith("/api/v1") else parsed.path
        body = self.read_body()
        me = self.current_user()
        if not me:
            self.send_json(fail(401, "未登录"), 401)
            return
        match = re.fullmatch(r"/tracks/(\d+)/lyrics", rest)
        if match:
            if me.get("role") not in ("admin", "root"):
                self.send_json(fail(403, "仅管理员可以执行该操作"), 403)
                return
            item = TRACK_MAP.get(int(match.group(1)))
            if not item:
                self.send_json(fail(404, "歌曲不存在"), 404)
                return
            lyrics = str(body.get("lyrics") or "")
            if not lyrics.strip() or len(lyrics) > 200000 or len(lyrics.splitlines()) > 10000:
                self.send_json(validation("歌词格式不合法", "body.lyrics"), 422)
                return
            item["lyrics"] = lyrics
            item["has_lyrics"] = True
            self.send_json(ok({"track_id": item["id"], "lyrics": item["lyrics"],
                               "updated_at": item["updated_at"]}))
            return
        if rest == "/favorite-lists/order":
            ids = body.get("list_ids") or []
            if not ids:
                self.send_json(validation("至少需要一个列表 id", "body.list_ids"), 422)
                return
            existing = sorted(l["id"] for l in LISTS)
            if sorted(ids) != existing or len(set(ids)) != len(ids):
                self.send_json(fail(400, "排序必须包含当前账号的全部歌单"), 400)
                return
            for index, lid in enumerate(ids):
                for item in LISTS:
                    if item["id"] == lid:
                        item["position"] = index
            self.send_json(ok({"count": len(ids)}))
            return
        match = re.fullmatch(r"/favorite-lists/(\d+)/order", rest)
        if match:
            lid = int(match.group(1))
            if not any(item["id"] == lid for item in LISTS):
                self.send_json(fail(404, "收藏列表不存在"), 404)
                return
            ids = [int(x) for x in (body.get("track_ids") or [])]
            if not ids:
                self.send_json(validation("至少需要一首歌曲", "body.track_ids"), 422)
                return
            for index, tid in enumerate(ids):
                if tid in FAVORITES:
                    FAVORITES[tid]["position"] = index
            self.send_json(ok({"count": len(ids)}))
            return
        self.send_json(fail(404, "接口不存在"), 404)

    # ------------------------------ 过滤 ------------------------------

    @staticmethod
    def filter_albums(items, query):
        keyword = (query.get("q") or "").strip()
        if not keyword:
            return items
        matched = []
        for item in items:
            haystack = " ".join([
                item["title"],
                item["description"] or "",
                " ".join(a["name"] for a in item["artists"]),
                " ".join(item["tags"]),
            ])
            if keyword in haystack:
                matched.append(item)
        return matched

    @staticmethod
    def filter_artists(items, query):
        keyword = (query.get("q") or "").strip()
        if not keyword:
            return items
        return [a for a in items if keyword in a["name"] or keyword in (a["bio"] or "")]


def main() -> int:
    parser = argparse.ArgumentParser(description="Guobeng Music Server 模拟后端")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"mock backend: http://{args.host}:{args.port}  (账号 admin / 密码 test)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
