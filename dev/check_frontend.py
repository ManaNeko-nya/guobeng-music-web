"""前端静态检查：JS 语法 + import/export 对应关系。

    python dev/check_frontend.py
"""

from __future__ import annotations

import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "app" / "static" / "js"

EXPORT_PATTERNS = [
    re.compile(r"^export\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)", re.M),
    re.compile(r"^export\s+(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)", re.M),
    re.compile(r"^export\s*\{([^}]*)\}", re.M),
]

IMPORT_PATTERN = re.compile(
    r'''import\s+(?:([A-Za-z_$][\w$]*)\s*,\s*)?(?:\{([^}]*)\}|\*\s+as\s+([A-Za-z_$][\w$]*))?\s*from\s*['"]([^'"]+)['"]''',
    re.S,
)


def exports_of(text: str) -> set[str]:
    names: set[str] = set()
    for pattern in EXPORT_PATTERNS:
        for match in pattern.finditer(text):
            chunk = match.group(1)
            for part in chunk.split(","):
                name = part.split(" as ")[-1].strip()
                if name:
                    names.add(name)
    return names


def imports_of(text: str) -> list[tuple[str, list[str], str]]:
    result = []
    for match in IMPORT_PATTERN.finditer(text):
        default_name = match.group(1)
        named = match.group(2)
        namespace = match.group(3)
        source = match.group(4)
        names: list[str] = []
        if named:
            for part in named.split(","):
                name = part.split(" as ")[0].strip()
                if name:
                    names.append(name)
        if default_name:
            names.append("default")
        if namespace:
            names.append("*")
        result.append((source, names, namespace or default_name or ""))
    return result


def main() -> int:
    files = sorted(ROOT.rglob("*.js"))
    if not files:
        print("没有找到前端文件")
        return 1

    problems: list[str] = []
    export_map: dict[Path, set[str]] = {}

    print("[1/2] 语法检查")
    with tempfile.TemporaryDirectory() as tmp:
        for path in files:
            source = path.read_text(encoding="utf-8")
            export_map[path] = exports_of(source)
            target = Path(tmp) / (path.stem + ".mjs")
            shutil.copy(path, target)
            result = subprocess.run(
                ["node", "--check", str(target)],
                capture_output=True,
                text=True,
            )
            if result.returncode != 0:
                message = (result.stderr or result.stdout).strip().splitlines()
                detail = " / ".join(message[:4]) if message else "未知语法错误"
                problems.append(f"{path.relative_to(ROOT)}: 语法错误 {detail}")
                print(f"  [FAIL] {path.relative_to(ROOT)}")
            else:
                print(f"  [ok]   {path.relative_to(ROOT)}")

    print("\n[2/2] import / export 对应检查")
    for path in files:
        source = path.read_text(encoding="utf-8")
        for target, names, _ in imports_of(source):
            if not target.startswith("."):
                continue
            resolved = (path.parent / target).resolve()
            if not resolved.exists():
                problems.append(f"{path.relative_to(ROOT)}: 引入了不存在的模块 {target}")
                print(f"  [FAIL] {path.relative_to(ROOT)} -> {target} 不存在")
                continue
            if "*" in names:
                continue
            available = export_map.get(resolved, set())
            missing = [name for name in names if name not in available]
            if missing:
                problems.append(
                    f"{path.relative_to(ROOT)}: {target} 未导出 {', '.join(missing)}"
                )
                print(f"  [FAIL] {path.relative_to(ROOT)} -> {target} 缺少 {', '.join(missing)}")
            else:
                print(f"  [ok]   {path.relative_to(ROOT)} -> {target}")

    print()
    if problems:
        print(f"发现 {len(problems)} 个问题：")
        for item in problems:
            print("  - " + item)
        return 1
    print(f"检查通过：{len(files)} 个文件")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
