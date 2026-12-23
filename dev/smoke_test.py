"""前端服务冒烟测试：逐个检查 BFF 接口的行为。

    python dev/smoke_test.py --base http://127.0.0.1:8080
"""

from __future__ import annotations

import argparse
import json
import urllib.error
import urllib.request
from http.cookiejar import CookieJar

PASSED = 0
FAILED = 0
OPENER = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))
CSRF = {"value": None}


def call(method, path, body=None, headers=None, raw=False):
    url = BASE + path
    data = None
    head = {"X-Requested-With": "XMLHttpRequest"}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        head["Content-Type"] = "application/json"
    if CSRF["value"]:
        head["X-CSRF-Token"] = CSRF["value"]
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


def main() -> int:
    print(f"目标：{BASE}")

    print("\n[1] 启动信息")
    status, payload, _ = call("GET", "/api/bootstrap")
    check("GET /api/bootstrap -> 200", status == 200, str(status))
    check("后端连通", payload.get("data", {}).get("backend", {}).get("ok") is True)
    check("未登录时 session 为 null", payload.get("data", {}).get("session") is None)

    print("\n[2] 安全校验")
    status, payload, _ = call("POST", "/api/auth/login", {"account": "x", "password": "y"},
                              headers={"X-Requested-With": "deleted"})
    check("缺少 X-Requested-With -> 403", status == 403, str(status))
    status, payload, _ = call("POST", "/api/auth/login", {"account": "x", "password": "y"},
                              headers={"X-Requested-With": "XMLHttpRequest"})
    check("无会话时登录校验交给后端 -> 401", status == 401, str(status))

    print("\n[3] 登录")
    status, payload, _ = call("POST", "/api/auth/login", {"account": "admin", "password": "test"})
    check("登录成功 -> 200", status == 200, str(payload))
    check("返回用户信息", bool(payload.get("data", {}).get("user")))
    status, payload, _ = call("GET", "/api/auth/session")
    check("会话有效", status == 200 and payload.get("data", {}).get("user"), str(status))
    check("返回 csrf 令牌", bool(payload.get("data", {}).get("csrf")))
    CSRF["value"] = payload.get("data", {}).get("csrf")

    status, payload, _ = call("POST", "/api/auth/login", {"account": "admin", "password": "wrong"})
    check("错误密码 -> 401", status == 401, str(status))

    status, payload, _ = call("PATCH", "/api/auth/profile", {"nickname": "x"},
                              headers={"X-CSRF-Token": "bad"})
    check("伪造 CSRF 令牌 -> 403", status == 403, str(status))

    print("\n[4] 曲库读取")
    status, payload, _ = call("GET", "/api/albums?page=1&page_size=5")
    check("GET /api/albums -> 200", status == 200, str(status))
    check("专辑列表非空", bool(payload.get("data", {}).get("items")))
    check("分页结构完整", "total_pages" in payload.get("data", {}))

    status, payload, _ = call("GET", "/api/albums/1")
    check("GET /api/albums/1 -> 200", status == 200, str(status))
    check("专辑带曲目", isinstance(payload.get("data", {}).get("tracks"), list))
    check("专辑无 owner_id（2.13.0 内容无所有者）", "owner_id" not in payload.get("data", {}))

    status, payload, _ = call("GET", "/api/artists")
    check("GET /api/artists -> 200", status == 200, str(status))
    status, payload, _ = call("GET", "/api/albums/mine")
    check("GET /api/albums/mine 已移除 -> 404", status == 404, str(status))
    status, payload, _ = call("GET", "/api/artists/mine")
    check("GET /api/artists/mine 已移除 -> 404", status == 404, str(status))
    status, payload, _ = call("GET", "/api/tracks")
    check("GET /api/tracks -> 200", status == 200, str(status))
    status, payload, _ = call("GET", "/api/artists/1/tracks")
    check("GET /api/artists/1/tracks -> 200", status == 200, str(status))

    print("\n[5] 统一搜索（后端 2.11.0 匹配率分层）")
    status, payload, _ = call("GET", "/api/search?q=%E5%A4%9C%E8%88%AA&scope=track")
    check("GET /api/search -> 200", status == 200, str(payload))
    check("搜索命中结果", len(payload.get("data", {}).get("items", [])) > 0)
    status, payload, _ = call("GET", "/api/search?q=x&scope=bogus")
    check("非法 scope -> 422", status == 422, str(status))
    status, payload, _ = call("GET", "/api/search?q=x&scope=track&field=bogus")
    check("非法 field -> 422", status == 422, str(status))

    print("\n[6] 歌词")
    status, payload, _ = call("GET", "/api/tracks/1/lyrics")
    check("GET 歌词 -> 200", status == 200, str(status))
    check("歌词内容非空", bool(payload.get("data", {}).get("lyrics")))
    status, payload, _ = call("PUT", "/api/tracks/1/lyrics", {"lyrics": "[00:01.00]测试"})
    check("PUT 歌词 -> 200", status == 200, str(payload))
    status, payload, _ = call("PUT", "/api/tracks/1/lyrics", {"lyrics": "  "})
    check("空歌词 -> 422", status == 422, str(status))

    print("\n[7] 评论 / 收藏 / 历史")
    status, payload, _ = call("POST", "/api/tracks/1/comments", {"content": "好听"})
    check("发表评论 -> 200", status == 200, str(payload))
    status, payload, _ = call("POST", "/api/tracks/1/comments", {"content": "  "})
    check("空评论 -> 422", status == 422, str(status))
    status, payload, _ = call("POST", "/api/tracks/1/comments", {"content": "x" * 2000})
    check("超长评论 -> 422", status == 422, str(status))

    status, payload, _ = call("GET", "/api/favorite-lists")
    check("收藏列表 -> 200", status == 200, str(status))
    status, payload, _ = call("POST", "/api/favorites", {"track_id": 1, "list_ids": [1]})
    check("加入收藏 -> 200", status == 200, str(payload))
    status, payload, _ = call("POST", "/api/favorites", {"track_id": 1})
    check("缺 list_ids -> 422", status == 422, str(status))
    status, payload, _ = call("GET", "/api/favorites/check-batch?track_ids=1,2")
    check("批量检查收藏 -> 200", status == 200, str(status))
    status, payload, _ = call("DELETE", "/api/favorites/1")
    check("取消收藏 -> 200", status == 200, str(status))

    status, payload, _ = call("POST", "/api/history", {"track_id": 1, "progress_sec": 12.5})
    check("上报历史 -> 200", status == 200, str(payload))
    status, payload, _ = call("GET", "/api/history")
    check("读取历史 -> 200", status == 200, str(status))
    status, payload, _ = call("DELETE", "/api/history")
    check("清空历史 -> 200", status == 200, str(status))

    print("\n[8] 媒体转发")
    status, body, headers = call("GET", "/api/media/audio/demo.wav", raw=True)
    check("GET 媒体 -> 200", status == 200, str(status))
    check("媒体有内容", len(body) > 1000, str(len(body)))
    status, body, headers = call("GET", "/api/media/audio/demo.wav",
                                 headers={"Range": "bytes=0-99"}, raw=True)
    check("Range 请求 -> 206", status == 206, str(status))
    check("Range 长度正确", len(body) == 100, str(len(body)))
    status, payload, _ = call("GET", "/api/media/../secret")
    check("路径穿越被拒 -> 404", status == 404, str(status))
    status, payload, _ = call("POST", "/api/media/link", {"path": "/media/audio/demo.wav"})
    check("换取签名链接 -> 200", status == 200, str(status))
    status, payload, _ = call("POST", "/api/media/link", {"path": "/etc/passwd"})
    check("非法媒体路径 -> 422", status == 422, str(status))
    status, payload, _ = call("GET", "/api/media/orphans")
    check("媒体空引用扫描 -> 200", status == 200, str(status))
    data = payload.get("data") or {}
    check("扫描结果字段完整",
          all(key in data for key in ("items", "total", "total_size", "dangling")), str(data)[:120])
    status, payload, _ = call("DELETE", "/api/media/orphans")
    check("清理空引用媒体 -> 200", status == 200, str(status))
    result = payload.get("data") or {}
    check("清理结果字段完整",
          all(key in result for key in ("deleted_files", "deleted_records", "freed_bytes", "failed")),
          str(result)[:120])
    status, payload, _ = call("GET", "/api/media/orphans")
    check("清理后空引用归零", status == 200 and (payload.get("data") or {}).get("total") == 0,
          str(payload)[:120])

    print("\n[9] 作品维护")
    status, payload, _ = call("PATCH", "/api/albums/1", {"title": "潮汐来信（改）"})
    check("编辑专辑 -> 200", status == 200, str(payload))
    status, payload, _ = call("PATCH", "/api/albums/1", {})
    check("空更新 -> 422", status == 422, str(status))
    status, payload, _ = call("PATCH", "/api/tracks/1", {"tags": "逗号，顿号 空格"})
    check("编辑歌曲标签 -> 200", status == 200, str(payload))
    status, payload, _ = call("PATCH", "/api/albums/1", {"tags": "x" * 100})
    check("超长标签 -> 422", status == 422, str(status))

    print("\n[10] 静态资源与页面")
    status, body, _ = call("GET", "/", raw=True)
    check("首页 -> 200", status == 200, str(status))
    check("首页包含 app.js", b"/static/js/app.js" in body)
    status, body, _ = call("GET", "/static/css/tokens.css", raw=True)
    check("样式表 -> 200", status == 200, str(status))
    status, body, _ = call("GET", "/album/1", raw=True)
    check("前端路由回落到首页", status == 200 and b"app.js" in body)
    status, payload, _ = call("GET", "/api/does-not-exist")
    check("未知接口 -> 404", status == 404, str(status))

    print("\n[11] 退出")
    status, payload, _ = call("POST", "/api/auth/logout", {"all": False})
    check("退出登录 -> 200", status == 200, str(payload))
    status, payload, _ = call("GET", "/api/auth/session")
    check("退出后会话失效 -> 401", status == 401, str(status))

    print(f"\n通过 {PASSED} 项，失败 {FAILED} 项")
    return 0 if FAILED == 0 else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8080")
    BASE = parser.parse_args().base
    raise SystemExit(main())
