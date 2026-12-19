"""统一搜索。

匹配率分层、标签继承等排序规则都在后端实现，
这里只负责参数收敛与结果归一化，不再在前端另写一套打分逻辑。
"""

from __future__ import annotations

from typing import Any

from ..errors import ApiProblem
from .base import Context
from .library import SORTS, normalize_album, normalize_artist, normalize_page, normalize_track

SCOPES = ("track", "album", "artist")

_NORMALIZERS = {
    "track": normalize_track,
    "album": normalize_album,
    "artist": normalize_artist,
}

_FIELDS = {
    "track": ("title", "tag"),
    "album": ("title", "description", "tag"),
    "artist": ("name", "bio"),
}

_MATCHES = ("fuzzy", "exact", "contains")


def search(ctx: Context, params: dict[str, Any]) -> dict[str, Any]:
    scope = (params.get("scope") or "track").strip()
    if scope not in SCOPES:
        raise ApiProblem(422, "scope 只能是 track / album / artist")

    query: dict[str, Any] = {"scope": scope}
    keyword = (params.get("q") or "").strip()
    if keyword:
        query["q"] = keyword
    field = (params.get("field") or "").strip()
    if field:
        if field not in _FIELDS[scope]:
            raise ApiProblem(422, f"field 在 scope={scope} 下只能是 {' / '.join(_FIELDS[scope])}")
        query["field"] = field
    match = (params.get("match") or "").strip()
    if match:
        if match not in _MATCHES:
            raise ApiProblem(422, "match 只能是 fuzzy / exact / contains")
        query["match"] = match
    sort = (params.get("sort") or "").strip()
    if sort:
        if sort not in SORTS[scope]:
            raise ApiProblem(422, f"sort 在 scope={scope} 下只能是 {' / '.join(SORTS[scope])}")
        query["sort"] = sort
    for key in ("page", "page_size"):
        value = params.get(key)
        if value not in (None, ""):
            query[key] = value

    data = ctx.json("GET", "/search", query=query)
    page = normalize_page(data, _NORMALIZERS[scope])
    page["scope"] = scope
    page["query"] = keyword
    return page
