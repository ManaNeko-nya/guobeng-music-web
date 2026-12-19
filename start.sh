#!/usr/bin/env bash
# 国崩音乐 Web 前端启动脚本（macOS / Linux）
set -e
cd "$(dirname "$0")"

if [ ! -x ".venv/bin/python" ]; then
  echo "[setup] 创建虚拟环境 .venv"
  python3 -m venv .venv
fi

PY=".venv/bin/python"
"$PY" -m pip install --upgrade pip >/dev/null 2>&1 || true
"$PY" -m pip install -r requirements.txt

echo "[run] 启动 http://127.0.0.1:8080"
exec "$PY" run.py "$@"
