#!/usr/bin/env python3
"""启动前端服务：python run.py

后端地址、监听地址与端口都读 config.json，可用命令行临时覆盖。
依赖只有 Flask，没有其它第三方库。
"""

from __future__ import annotations

import argparse
import logging
import socket
import sys
import threading
import webbrowser
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from app.config import APP_NAME, APP_VERSION, ConfigError, load_config  # noqa: E402


def local_addresses() -> list[str]:
    addresses: list[str] = []
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
            address = info[4][0]
            if address and not address.startswith("127.") and address not in addresses:
                addresses.append(address)
    except OSError as exc:
        print(f"[warn] 读取局域网地址失败：{exc}", file=sys.stderr)
    return addresses


def main(argv: list[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except (OSError, ValueError) as exc:
            print(f"[warn] 控制台编码设置失败：{exc}", file=sys.stderr)

    parser = argparse.ArgumentParser(prog="run.py", description=f"{APP_NAME} 前端服务")
    parser.add_argument("--config", default=str(BASE_DIR / "config.json"), help="配置文件路径")
    parser.add_argument("--backend", default=None, help="临时覆盖后端地址，如 http://127.0.0.1:8000")
    parser.add_argument("--host", default=None, help="临时覆盖监听地址")
    parser.add_argument("--port", type=int, default=None, help="临时覆盖监听端口")
    parser.add_argument("--open-browser", action="store_true", default=None, help="启动后自动打开浏览器")
    parser.add_argument("--version", action="version", version=f"{APP_NAME} {APP_VERSION}")
    args = parser.parse_args(argv)

    try:
        cfg = load_config(
            Path(args.config),
            {
                "backend_url": args.backend,
                "host": args.host,
                "port": args.port,
                "open_browser": args.open_browser,
            },
        )
    except ConfigError as exc:
        print(f"[config] 配置错误：{exc}")
        return 2
    except OSError as exc:
        print(f"[config] 读取或写入配置失败：{exc}")
        return 2

    try:
        import flask  # noqa: F401
    except ModuleNotFoundError as exc:
        missing = exc.name or "依赖"
        print(
            f"\n缺少 Python 依赖：{missing}\n\n"
            "请先安装（建议在项目内建虚拟环境）：\n"
            "  python -m venv .venv\n"
            "  .venv\\Scripts\\activate        # Windows\n"
            "  source .venv/bin/activate      # macOS / Linux\n"
            "  python -m pip install -r requirements.txt\n"
        )
        return 3

    from app import create_app

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )
    application = create_app(cfg)

    print("=" * 68)
    print(f"  {APP_NAME} {APP_VERSION}")
    print(f"  前端监听 : {cfg.host}:{cfg.port}")
    print(f"  后端地址 : {cfg.backend_url}")
    print(f"  配置文件 : {cfg.path}")
    print(f"  本机访问 : http://127.0.0.1:{cfg.port}")
    if cfg.host in ("0.0.0.0", "::", ""):
        for address in local_addresses():
            print(f"  局域网   : http://{address}:{cfg.port}")
    print("=" * 68)

    if cfg.open_browser:
        url = f"http://127.0.0.1:{cfg.port}"
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()

    try:
        application.run(
            host=cfg.host,
            port=cfg.port,
            threaded=True,
            use_reloader=False,
            debug=False,
        )
    except KeyboardInterrupt:
        print("\n已停止。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
