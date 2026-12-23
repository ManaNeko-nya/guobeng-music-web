"""本地模拟后端：按 Guobeng Music Server 2.14.0 契约提供最小可用实现。

只用于前端联调与自测，数据全部在内存里。
    python dev/mock_backend.py --port 8000
"""

from __future__ import annotations

import argparse
import json
import math
import re
import struct
import threading
import time
import uuid as uuidlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

USERS = {
    "root": {
        "id": "00000000-0000-0000-0000-000000000000",
        "username": "root",
        "nickname": "超级管理员",
        "avatar_url": None,
        "bio": "本地模拟 root",
        "role": "root",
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
        "created_at": "2026-02-01T00:00:00",
        "last_login_at": None,
    }
}

LOCK = threading.Lock()
SESSIONS: dict[str, dict] = {}
LISTS = [{"id": 1, "name": "默认列表", "count": 0, "position": 0}]
FAVORITES: dict[int, dict] = {}
HISTORY: dict[int, dict] = {}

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
        "file_md5": f"{tid:032x}",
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


def ok(data=None, message="ok"):
    return {"code": 0, "message": message, "data": data}


def fail(code, message, data=None):
    return {"code": code, "message": message, "data": data}


def page(items, page_no=1, page_size=20):
    total = len(items)
    start = (page_no - 1) * page_size
    return {
        "items": items[start:start + page_size],
        "total": total,
        "page": page_no,
        "page_size": page_size,
        "total_pages": max(1, math.ceil(total / page_size)) if page_size else 1,
    }


def token():
    return uuidlib.uuid4().hex


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_args):
        pass

    # ------------------------------ 工具 ------------------------------

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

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

        if path == "/health":
            self.send_json(ok({"status": "running", "version": "2.14.0", "debug": False,
                               "stats": {"artists": len(ARTISTS), "albums": len(ALBUMS),
                                         "tracks": len(TRACKS), "users": len(USERS)}}))
            return

        if path.startswith("/media/"):
            range_header = self.headers.get("Range")
            if range_header and range_header.startswith("bytes="):
                spec = range_header.split("=", 1)[1]
                start_text, _, end_text = spec.partition("-")
                start = int(start_text or 0)
                end = int(end_text) if end_text else len(WAV) - 1
                if start >= len(WAV):
                    self.send_response(416)
                    self.send_header("Content-Range", "bytes */" + str(len(WAV)))
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                end = min(end, len(WAV) - 1)
                chunk = WAV[start:end + 1]
                self.send_response(206)
                self.send_header("Content-Type", "audio/wav")
                self.send_header("Content-Range", "bytes " + str(start) + "-" + str(end) + "/" + str(len(WAV)))
                self.send_header("Content-Length", str(len(chunk)))
                self.send_header("Accept-Ranges", "bytes")
                self.end_headers()
                self.wfile.write(chunk)
                return
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(WAV)))
            self.send_header("Accept-Ranges", "bytes")
            self.end_headers()
            self.wfile.write(WAV)
            return

        if not path.startswith("/api/v1/"):
            self.send_json(fail(404, "接口不存在"), 404)
            return

        rest = path[len("/api/v1"):]
        me = self.current_user()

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
            self.send_json(ok(page(items, int(query.get("page", 1)), int(query.get("page_size", 20)))))
            return
        if rest.startswith("/users/"):
            for user in USERS.values():
                if user["id"] == rest.split("/")[-1]:
                    self.send_json(ok(user))
                    return
            self.send_json(fail(404, "用户不存在"), 404)
            return

        if rest == "/albums":
            items = [a for a in ALBUMS if a["is_public"]]
            self.send_json(ok(page(self.filter_albums(items, query), int(query.get("page", 1)),
                                   int(query.get("page_size", 20)))))
            return
        if rest == "/albums/recommendations":
            self.send_json(ok({"items": ALBUMS[:int(query.get("limit", 12))]}))
            return

        match = re.fullmatch(r"/albums/(\d+)", rest)
        if match:
            item = ALBUM_MAP.get(int(match.group(1)))
            if not item:
                self.send_json(fail(404, "专辑不存在"), 404)
                return
            payload = dict(item)
            payload["tracks"] = [t for t in TRACKS if t["album_id"] == item["id"]]
            self.send_json(ok(payload))
            return

        match = re.fullmatch(r"/albums/(\d+)/tracks", rest)
        if match:
            items = [t for t in TRACKS if t["album_id"] == int(match.group(1))]
            self.send_json(ok(page(items, int(query.get("page", 1)), int(query.get("page_size", 20)))))
            return

        if rest == "/artists":
            self.send_json(ok(page(self.filter_artists(ARTISTS, query), int(query.get("page", 1)),
                                   int(query.get("page_size", 20)))))
            return

        match = re.fullmatch(r"/artists/(\d+)", rest)
        if match:
            item = ARTIST_MAP.get(int(match.group(1)))
            if not item:
                self.send_json(fail(404, "艺人不存在"), 404)
                return
            payload = dict(item)
            payload["albums"] = [a for a in ALBUMS if item in a["artists"]]
            self.send_json(ok(payload))
            return

        match = re.fullmatch(r"/artists/(\d+)/tracks", rest)
        if match:
            aid = int(match.group(1))
            items = [t for t in TRACKS if any(a["id"] == aid for a in t["artists"])]
            self.send_json(ok(page(items, int(query.get("page", 1)), int(query.get("page_size", 20)))))
            return

        if rest == "/tracks":
            items = [t for t in TRACKS if t["album"]["is_public"]]
            keyword = (query.get("q") or "").strip()
            if keyword:
                items = [t for t in items if keyword in t["title"] or
                         any(keyword in tag for tag in t["tags"])]
            self.send_json(ok(page(items, int(query.get("page", 1)), int(query.get("page_size", 20)))))
            return

        match = re.fullmatch(r"/tracks/(\d+)", rest)
        if match:
            item = TRACK_MAP.get(int(match.group(1)))
            if not item:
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
            self.send_json(ok(page([], 1, 20)))
            return

        if rest == "/search":
            scope = query.get("scope", "track")
            keyword = (query.get("q") or "").strip()
            if scope == "album":
                items = self.filter_albums([a for a in ALBUMS if a["is_public"]], query)
            elif scope == "artist":
                items = self.filter_artists(ARTISTS, query)
            else:
                items = [t for t in TRACKS if t["album"]["is_public"]]
                if keyword:
                    items = [t for t in items if keyword in t["title"] or
                             any(keyword in tag for tag in t["tags"]) or
                             keyword in t["album"]["title"]]
            self.send_json(ok(page(items, int(query.get("page", 1)), int(query.get("page_size", 20)))))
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
            self.send_json(ok(page(items, int(query.get("page", 1)), int(query.get("page_size", 20)))))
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
            ids = [int(x) for x in (query.get("track_ids") or "").split(",") if x.strip()]
            self.send_json(ok([{"track_id": i, "favorited": i in FAVORITES,
                                 "list_ids": FAVORITES.get(i, {}).get("list_ids", []),
                                 "collected_at": FAVORITES.get(i, {}).get("collected_at")}
                                for i in ids]))
            return

        if rest == "/history":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            items = [dict(h) for h in HISTORY.values()]
            self.send_json(ok(page(items, int(query.get("page", 1)), int(query.get("page_size", 20)))))
            return

        self.send_json(fail(404, "接口不存在"), 404)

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
            access = token()
            refresh = token()
            with LOCK:
                SESSIONS[access] = {"username": account, "refresh": refresh}
                SESSIONS[refresh] = {"username": account, "refresh": refresh, "kind": "refresh"}
            self.send_json(ok({"user": user, "tokens": {
                "access_token": access, "refresh_token": refresh,
                "token_type": "bearer", "expires_in": 1800, "refresh_expires_in": 604800}}))
            return

        if rest == "/auth/register":
            username = str(body.get("username") or "")
            if username in USERS:
                self.send_json(fail(409, "用户名已存在"), 409)
                return
            user = {"id": str(uuidlib.uuid4()), "username": username,
                    "nickname": body.get("nickname") or username, "avatar_url": None,
                    "bio": None, "role": "user", "created_at": "2026-06-01T00:00:00",
                    "last_login_at": None}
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

        if rest == "/favorites":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            tid = int(body.get("track_id") or 0)
            list_ids = [int(x) for x in (body.get("list_ids") or [1])]
            position = min([f.get("position") or 0 for f in FAVORITES.values()] + [0]) - 1
            FAVORITES[tid] = {"id": tid, "track_id": tid,
                              "created_at": "2026-06-01T00:00:00",
                              "collected_at": "2026-06-01T00:00:00",
                              "list_ids": list_ids,
                              "position": position,
                              "track": TRACK_MAP.get(tid)}
            self.send_json(ok(FAVORITES[tid]))
            return

        if rest == "/favorite-lists":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            item = {"id": len(LISTS) + 1, "name": body.get("name") or "新列表",
                    "count": 0, "position": len(LISTS)}
            LISTS.append(item)
            self.send_json(ok(decorate_list(item)))
            return

        if rest == "/history":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            tid = int(body.get("track_id") or 0)
            item = {"id": tid, "track_id": tid, "progress_sec": float(body.get("progress_sec") or 0),
                    "duration_sec": float(body.get("duration_sec") or 0),
                    "completed": bool(body.get("completed")), "track": TRACK_MAP.get(tid)}
            HISTORY[tid] = item
            self.send_json(ok(item))
            return

        match = re.fullmatch(r"/tracks/(\d+)/comments", rest)
        if match:
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            tid = int(match.group(1))
            comment = {"id": int(time.time() * 1000 % 100000), "track_id": tid,
                       "parent_id": body.get("parent_id"), "content": body.get("content"),
                       "created_at": "2026-06-01T00:00:00", "author": me["nickname"],
                       "author_id": me["id"], "author_avatar": None, "source": None,
                       "replies": []}
            self.send_json(ok(comment))
            return

        match = re.fullmatch(r"/tracks/(\d+)/audio-link", rest)
        if match:
            tid = int(match.group(1))
            item = TRACK_MAP.get(tid)
            if not item:
                self.send_json(fail(404, "音频不存在"), 404)
                return
            self.send_json(ok({"url": item["audio_url"] + "?exp=1&sig=x", "expires_in": 600}))
            return

        if rest == "/media/link":
            path = str(body.get("path") or "")
            if not path.startswith("/media/"):
                self.send_json(fail(422, "path 非法"), 422)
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
        if rest == "/history":
            if not me:
                self.send_json(fail(401, "未登录"), 401)
                return
            HISTORY.clear()
            self.send_json(ok({"deleted": 0}))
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
            item = ALBUM_MAP.get(int(match.group(1)))
            if not item:
                self.send_json(fail(404, "专辑不存在"), 404)
                return
            for key in ("title", "description", "cover_url", "score", "release_date", "album_type", "is_public"):
                if key in body:
                    item[key] = body[key]
            if "tags" in body:
                item["tags"] = body["tags"] or []
            self.send_json(ok(item))
            return
        match = re.fullmatch(r"/tracks/(\d+)", rest)
        if match:
            item = TRACK_MAP.get(int(match.group(1)))
            if not item:
                self.send_json(fail(404, "歌曲不存在"), 404)
                return
            for key in ("title", "duration_sec"):
                if key in body:
                    item[key] = body[key]
            if "tags" in body:
                item["tags"] = body["tags"] or []
            self.send_json(ok(item))
            return
        match = re.fullmatch(r"/favorites/(\d+)", rest)
        if match:
            fid = int(match.group(1))
            entry = FAVORITES.get(fid)
            if not entry:
                self.send_json(fail(404, "收藏不存在"), 404)
                return
            if "list_ids" in body:
                entry["list_ids"] = [int(x) for x in (body.get("list_ids") or [])]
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
            item = TRACK_MAP.get(int(match.group(1)))
            if not item:
                self.send_json(fail(404, "歌曲不存在"), 404)
                return
            item["lyrics"] = body.get("lyrics") or ""
            item["has_lyrics"] = bool(item["lyrics"])
            self.send_json(ok({"track_id": item["id"], "lyrics": item["lyrics"],
                               "updated_at": item["updated_at"]}))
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
