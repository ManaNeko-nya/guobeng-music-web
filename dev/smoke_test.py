"""前端服务冒烟测试：逐个检查 BFF 接口的行为（后端 0.2.15 契约）。

    python dev/smoke_test.py --base http://127.0.0.1:8080
"""

from __future__ import annotations

import argparse
import json
import urllib.error
import urllib.request

PASSED = 0
FAILED = 0
OPENER = urllib.request.build_opener()


def call(method, path, body=None, headers=None, raw=False):
    url = BASE + path
    data = None
    head = {"X-Requested-With": "XMLHttpRequest"}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        head["Content-Type"] = "application/json"
    head.update(headers or {})
    request = urllib.request.Request(url, data=data, headers=head, method=method)
    try:
        with OPENER.open(request, timeout=20) as response:
            payload = response.read()
            if raw:
                return response.status, payload, dict(response.headers)
            return response.status, json.loads(payload.decode("utf-8")), dict(response.headers)
    except urllib.error.HTTPError as exc:
        payload = exc.read()
        if raw:
            return exc.code, payload, dict(exc.headers or {})
        try:
            return exc.code, json.loads(payload.decode("utf-8")), dict(exc.headers or {})
        except (UnicodeDecodeError, json.JSONDecodeError):
            return exc.code, {"raw": payload[:200].decode("utf-8", "replace")}, dict(exc.headers or {})


def check(name, condition, detail=""):
    global PASSED, FAILED
    if condition:
        PASSED += 1
        print(f"  [ok]   {name}")
    else:
        FAILED += 1
        print(f"  [FAIL] {name}  {detail}")


def bearer(token):
    return {"Authorization": "Bearer " + token} if token else {}


def main() -> int:
    print(f"目标：{BASE}")

    print("\n[1] 启动信息与响应头")
    status, payload, headers = call("GET", "/api/bootstrap")
    data = payload.get("data") or {}
    check("GET /api/bootstrap -> 200", status == 200, str(status))
    check("后端连通", data.get("backend", {}).get("ok") is True)
    check("未登录时 session 为 null", data.get("session") is None)
    check("响应带 X-API-Version: v1", headers.get("X-API-Version") == "v1", str(headers))
    check("响应带 X-Request-ID", bool(headers.get("X-Request-ID")), str(headers))

    print("\n[2] 安全校验与错误信封")
    status, payload, _ = call("POST", "/api/auth/login", {"account": "x", "password": "y"},
                              headers={"X-Requested-With": "deleted"})
    check("缺少 X-Requested-With -> 403", status == 403, str(status))
    check("失败响应带 error 与 request_id",
          payload.get("error") == "forbidden" and bool(payload.get("request_id")), str(payload))
    status, payload, _ = call("GET", "/api/health", headers={"Authorization": "Bearer invalid"})
    check("无效令牌访问 /api/health -> 401", status == 401, str(status))
    check("401 错误码 unauthorized", payload.get("error") == "unauthorized", str(payload))
    status, payload, _ = call("GET", "/api/does-not-exist")
    check("未知接口 -> 404", status == 404, str(status))
    check("404 错误码 not_found", payload.get("error") == "not_found", str(payload))

    print("\n[3] 登录与健康检查")
    status, payload, _ = call("POST", "/api/auth/login", {"account": "admin", "password": "test"})
    check("登录成功 -> 200", status == 200, str(payload))
    login = payload.get("data") or {}
    token = (login.get("tokens") or {}).get("access_token") or ""
    check("返回用户信息与令牌", bool(login.get("user")) and bool(token))
    check("tokens 含 refresh_expires_in",
          (login.get("tokens") or {}).get("refresh_expires_in") == 604800, str(login.get("tokens")))
    status, payload, _ = call("GET", "/api/auth/session", headers=bearer(token))
    check("会话有效", status == 200 and bool((payload.get("data") or {}).get("user")), str(status))

    status, payload, _ = call("POST", "/api/auth/login", {"account": "admin", "password": "wrong"})
    check("错误密码 -> 401", status == 401, str(status))

    status, payload, _ = call("GET", "/api/health")
    public_health = payload.get("data") or {}
    check("公开 /api/health 只返回 status",
          status == 200 and public_health.get("status") == "running" and "version" not in public_health,
          str(public_health))
    status, payload, _ = call("GET", "/api/health", headers=bearer(token))
    admin_health = payload.get("data") or {}
    check("管理员 /api/health 带版本与统计",
          status == 200 and bool(admin_health.get("version")) and "stats" in admin_health,
          str(admin_health))

    print("\n[4] 曲库读取与分页")
    status, payload, _ = call("GET", "/api/albums?page=1&page_size=1")
    data = payload.get("data") or {}
    check("GET /api/albums -> 200", status == 200, str(status))
    check("专辑列表非空", bool(data.get("items")))
    check("分页结构含 next_cursor", "next_cursor" in data, str(data.keys()))
    cursor = data.get("next_cursor")
    if cursor:
        status, payload, _ = call("GET", "/api/albums?page_size=1&cursor=" + str(cursor))
        check("cursor 翻页 -> 200", status == 200 and bool((payload.get("data") or {}).get("items")),
              str(status))

    status, payload, _ = call("GET", "/api/albums/1")
    album = payload.get("data") or {}
    check("GET /api/albums/1 -> 200", status == 200, str(status))
    check("专辑带曲目", isinstance(album.get("tracks"), list))
    check("专辑无 owner_id", "owner_id" not in album)

    status, payload, _ = call("GET", "/api/artists")
    check("GET /api/artists -> 200", status == 200, str(status))
    status, payload, _ = call("GET", "/api/tracks")
    tracks = payload.get("data") or {}
    check("GET /api/tracks -> 200", status == 200, str(status))
    first_track = (tracks.get("items") or [{}])[0]
    check("歌曲含 file_sha256 且无 file_md5",
          "file_sha256" in first_track and "file_md5" not in first_track, str(first_track))
    status, payload, _ = call("GET", "/api/artists/1/tracks")
    check("GET /api/artists/1/tracks -> 200", status == 200, str(status))
    status, payload, _ = call("GET", "/api/albums/mine")
    check("GET /api/albums/mine 已移除 -> 404", status == 404, str(status))

    print("\n[5] 统一搜索")
    status, payload, _ = call("GET", "/api/search?q=%E5%A4%9C%E8%88%AA&scope=track")
    check("GET /api/search -> 200", status == 200, str(payload))
    check("搜索命中结果", len((payload.get("data") or {}).get("items", [])) > 0)
    status, payload, _ = call("GET", "/api/search?q=x&scope=bogus")
    check("非法 scope -> 422", status == 422, str(status))
    check("422 错误码 validation_error", payload.get("error") == "validation_error", str(payload))

    print("\n[6] 歌词")
    status, payload, _ = call("GET", "/api/tracks/1/lyrics")
    check("GET 歌词 -> 200", status == 200, str(status))
    status, payload, _ = call("PUT", "/api/tracks/1/lyrics", {"lyrics": "[00:01.00]测试"},
                              headers=bearer(token))
    check("PUT 歌词 -> 200", status == 200, str(payload))
    status, payload, _ = call("PUT", "/api/tracks/1/lyrics", {"lyrics": "  "},
                              headers=bearer(token))
    check("空歌词 -> 422", status == 422, str(status))

    print("\n[7] 评论 / 收藏 / 历史")
    status, payload, _ = call("POST", "/api/tracks/1/comments", {"content": "好听"},
                              headers=bearer(token))
    comment = payload.get("data") or {}
    check("发表评论 -> 200", status == 200 and bool(comment.get("author_id")), str(payload))
    status, payload, _ = call("POST", "/api/tracks/1/comments", {"content": "  "},
                              headers=bearer(token))
    check("空评论 -> 422", status == 422, str(status))
    status, payload, _ = call("POST", "/api/tracks/1/comments", {"content": "x" * 2000},
                              headers=bearer(token))
    check("超长评论 -> 422", status == 422, str(status))
    if comment.get("id"):
        status, payload, _ = call("DELETE", f"/api/comments/{comment['id']}",
                                  headers=bearer(token))
        check("删除评论 -> 200", status == 200, str(status))

    status, payload, _ = call("GET", "/api/favorite-lists", headers=bearer(token))
    check("收藏列表 -> 200", status == 200, str(status))
    status, payload, _ = call("POST", "/api/favorites", {"track_id": 1, "list_ids": [1]},
                              headers=bearer(token))
    check("加入收藏 -> 200", status == 200, str(payload))
    status, payload, _ = call("POST", "/api/favorites", {"track_id": 1},
                              headers=bearer(token))
    check("缺 list_ids -> 422", status == 422, str(status))
    status, payload, _ = call("GET", "/api/favorites/check/1", headers=bearer(token))
    check("单曲收藏检查 -> 200 且已收藏",
          status == 200 and (payload.get("data") or {}).get("favorited") is True, str(payload))
    status, payload, _ = call("GET", "/api/favorites/check-batch?track_ids=1,2",
                              headers=bearer(token))
    check("批量检查收藏 -> 200", status == 200, str(status))
    status, payload, _ = call("GET", "/api/favorites/check-batch?track_ids=1,abc",
                              headers=bearer(token))
    check("批量检查非法 ID -> 422",
          status == 422 and (payload.get("data", {}).get("errors") or [{}])[0].get("field") == "track_ids",
          str(payload))
    status, payload, _ = call("GET", "/api/favorites/check-batch?track_ids=",
                              headers=bearer(token))
    check("批量检查空串 -> 空数组", status == 200 and payload.get("data") == [], str(payload))
    status, payload, _ = call("DELETE", "/api/favorites/1", headers=bearer(token))
    check("取消收藏 -> 200", status == 200, str(status))

    status, payload, _ = call("POST", "/api/history",
                              {"track_id": 1, "progress_sec": 12.5, "duration_sec": 200},
                              headers=bearer(token))
    check("上报历史 -> 200", status == 200, str(payload))
    status, payload, _ = call("GET", "/api/history/track/1", headers=bearer(token))
    check("单曲历史 -> 200", status == 200 and payload.get("data"), str(payload))
    status, payload, _ = call("GET", "/api/history", headers=bearer(token))
    check("读取历史 -> 200", status == 200, str(status))
    status, payload, _ = call("DELETE", "/api/history", headers=bearer(token))
    check("清空历史 -> 200", status == 200, str(status))
    status, payload, _ = call("GET", "/api/history/track/1", headers=bearer(token))
    check("清空后单曲历史为 null", status == 200 and payload.get("data") is None, str(payload))

    print("\n[8] 媒体转发")
    status, body, _ = call("GET", "/api/media/audio/demo.wav", raw=True)
    check("GET 媒体 -> 200", status == 200, str(status))
    check("媒体有内容", len(body) > 1000, str(len(body)))
    status, body, _ = call("GET", "/api/media/audio/demo.wav",
                           headers={"Range": "bytes=0-99"}, raw=True)
    check("Range 请求 -> 206", status == 206, str(status))
    check("Range 长度正确", len(body) == 100, str(len(body)))
    status, payload, _ = call("GET", "/api/media/../secret")
    check("路径穿越被拒 -> 404", status == 404, str(status))
    status, payload, _ = call("POST", "/api/media/link", {"path": "/media/audio/demo.wav"})
    check("换取签名链接 -> 200", status == 200, str(status))
    status, payload, _ = call("POST", "/api/media/link", {"path": "/etc/passwd"})
    check("非法媒体路径 -> 422", status == 422, str(status))
    status, payload, _ = call("POST", "/api/tracks/1/audio-link", headers=bearer(token))
    check("音频签名链接 -> 200", status == 200 and bool((payload.get("data") or {}).get("url")),
          str(payload))
    status, payload, _ = call("GET", "/api/media/orphans", headers=bearer(token))
    check("媒体空引用扫描 -> 200", status == 200, str(status))
    data = payload.get("data") or {}
    check("扫描结果字段完整",
          all(key in data for key in ("items", "total", "total_size", "dangling")), str(data)[:120])
    status, payload, _ = call("DELETE", "/api/media/orphans", headers=bearer(token))
    check("清理空引用媒体 -> 200", status == 200, str(status))
    result = payload.get("data") or {}
    check("清理结果字段完整",
          all(key in result for key in ("deleted_files", "deleted_records", "freed_bytes", "failed")),
          str(result)[:120])
    status, payload, _ = call("GET", "/api/media/orphans", headers=bearer(token))
    check("清理后空引用归零", status == 200 and (payload.get("data") or {}).get("total") == 0,
          str(payload)[:120])

    print("\n[9] 作品维护")
    status, payload, _ = call("PATCH", "/api/albums/1", {"title": "潮汐来信（改）"},
                              headers=bearer(token))
    check("编辑专辑 -> 200", status == 200, str(payload))
    status, payload, _ = call("PATCH", "/api/albums/1", {}, headers=bearer(token))
    check("空更新 -> 422", status == 422, str(status))
    status, payload, _ = call("PATCH", "/api/tracks/1", {"tags": "逗号，顿号 空格"},
                              headers=bearer(token))
    check("编辑歌曲标签 -> 200", status == 200, str(payload))
    status, payload, _ = call("PATCH", "/api/albums/1", {"tags": "x" * 100},
                              headers=bearer(token))
    check("超长标签 -> 422", status == 422, str(status))

    print("\n[10] 账户管理（仅 root）")
    status, payload, _ = call("GET", "/api/admin/users", headers=bearer(token))
    check("非 root 访问账户列表 -> 403", status == 403, str(status))
    status, payload, _ = call("POST", "/api/auth/login", {"account": "root", "password": "test"})
    root_token = (((payload.get("data") or {}).get("tokens") or {}).get("access_token")) or ""
    status, payload, _ = call("GET", "/api/admin/users?page=1&page_size=20",
                              headers=bearer(root_token))
    users_page = payload.get("data") or {}
    check("root 列出账户 -> 200", status == 200 and bool(users_page.get("items")), str(payload))
    check("账户分页含 next_cursor", "next_cursor" in users_page, str(users_page.keys()))
    check("账户对象含 active", "active" in (users_page.get("items") or [{}])[0],
          str(users_page.get("items")))

    print("\n[11] 静态资源与页面")
    status, body, _ = call("GET", "/", raw=True)
    check("首页 -> 200", status == 200, str(status))
    check("首页包含 app.js", b"/static/js/app.js" in body)
    status, body, _ = call("GET", "/static/css/tokens.css", raw=True)
    check("样式表 -> 200", status == 200, str(status))
    status, body, _ = call("GET", "/album/1", raw=True)
    check("前端路由回落到首页", status == 200 and b"app.js" in body)

    print("\n[12] 退出")
    status, payload, _ = call("POST", "/api/auth/logout", {"all": False},
                              headers=bearer(token))
    check("退出登录 -> 200", status == 200, str(payload))
    status, payload, _ = call("GET", "/api/auth/session", headers=bearer(token))
    check("退出后会话失效 -> 401", status == 401, str(status))

    print(f"\n通过 {PASSED} 项，失败 {FAILED} 项")
    return 0 if FAILED == 0 else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8080")
    BASE = parser.parse_args().base
    raise SystemExit(main())
