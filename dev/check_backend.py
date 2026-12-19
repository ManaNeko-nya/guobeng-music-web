"""后端静态检查：语法编译 + 未使用的导入。

    python dev/check_backend.py
"""

from __future__ import annotations

import ast
import py_compile
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "app"


def imported_names(tree: ast.AST) -> set[str]:
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                names.add((alias.asname or alias.name).split(".")[0])
        elif isinstance(node, ast.ImportFrom):
            for alias in node.names:
                if alias.name != "*":
                    names.add(alias.asname or alias.name)
    return names


def used_names(tree: ast.AST) -> set[str]:
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Name):
            names.add(node.id)
        elif isinstance(node, ast.Attribute):
            current = node
            while isinstance(current, ast.Attribute):
                current = current.value
            if isinstance(current, ast.Name):
                names.add(current.id)
    return names


def main() -> int:
    files = sorted(ROOT.rglob("*.py"))
    if not files:
        print("没有找到后端文件")
        return 1

    problems: list[str] = []
    for path in files:
        try:
            py_compile.compile(str(path), doraise=True, cfile=str(path) + ".check")
            Path(str(path) + ".check").unlink(missing_ok=True)
            print(f"  [ok]   {path.relative_to(ROOT)}")
        except py_compile.PyCompileError as exc:
            problems.append(f"{path.relative_to(ROOT)}: {exc}")
            print(f"  [FAIL] {path.relative_to(ROOT)}")
            continue

        source = path.read_text(encoding="utf-8")
        tree = ast.parse(source)
        imported = imported_names(tree)
        used = used_names(tree)
        # 字符串里的类型注解也算使用，保守起见只报告明显没用的
        unused = sorted(
            name
            for name in imported
            # __future__ 是编译指令，不算未使用
            if name != "annotations"
            and name not in used
            and f'"{name}' not in source
            and f"'{name}" not in source
        )
        if unused:
            problems.append(f"{path.relative_to(ROOT)}: 未使用的导入 {', '.join(unused)}")
            print(f"  [warn] {path.relative_to(ROOT)}: 未使用的导入 {', '.join(unused)}")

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
