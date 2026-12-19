"""一次性迁移：把内联 style 换成设计系统里的工具类。

    python dev/normalize_inline_styles.py
"""

from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "app" / "static" / "js"

MAP = {
    "aspect-ratio:1": "skeleton-cover",
    "height:12px;width:76%;margin-top:10px": "skeleton-title",
    "height:10px;width:48%;margin-top:7px": "skeleton-meta",
    "height:44px;margin:4px 8px": "skeleton-row",
    "height:220px": "skeleton-block",
    "margin-bottom:12px": "u-mb-3",
    "margin-bottom:14px": "u-mb-4",
    "margin-top:6px": "u-mt-1",
    "margin-top:8px": "u-mt-2",
    "margin-top:14px": "u-mt-4",
    "margin-top:16px": "u-mt-5",
    "margin-left:auto": "u-ml-auto",
    "cursor:pointer": "u-cursor",
    "width:100%": "u-w-full",
    "width:64px": "u-w-64",
    "grid-template-columns:1fr 1fr;gap:12px": "u-grid-2",
    "min-height:80px": "u-min-h-80",
    "min-height:100px": "u-min-h-100",
    "min-height:320px": "u-min-h-320",
    "font-size:15px": "u-fs-15",
    "width:0%": "",
}

TAG = re.compile(r"<[a-zA-Z][^>]*>")


def rewrite(tag: str) -> str:
    match = re.search(r'\sstyle="([^"]*)"', tag)
    if not match:
        return tag
    utility = MAP.get(match.group(1))
    if utility is None:
        return tag  # 动态数值（进度条百分比）保留
    tag = tag[: match.start()] + tag[match.end():]
    if not utility:
        return tag
    class_match = re.search(r'class="([^"]*)"', tag)
    if class_match:
        return tag[: class_match.start(1)] + class_match.group(1) + " " + utility + tag[class_match.end(1):]
    return re.sub(r"^<([a-zA-Z][\w-]*)", r"<\1 class=\"" + utility + "\"", tag)


def main() -> int:
    changed = 0
    for path in sorted(ROOT.rglob("*.js")):
        source = path.read_text(encoding="utf-8")
        updated = TAG.sub(lambda m: rewrite(m.group(0)), source)
        if updated != source:
            path.write_text(updated, encoding="utf-8")
            changed += 1
            print(f"  [ok] {path.relative_to(ROOT)}")
    print(f"处理了 {changed} 个文件")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
