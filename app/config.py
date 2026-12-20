"""配置加载：config.json > 环境变量 > 命令行。

后端地址与本服务的监听地址、端口都写在这里，改配置即可，不需要动代码。
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlparse

APP_NAME = "国崩音乐 Web"
APP_VERSION = "2.0.0"

DEFAULT_CONFIG: dict[str, object] = {
    "backend_url": "http://127.0.0.1:8000",
    "host": "0.0.0.0",
    "port": 8080,
    "session_ttl_hours": 12,
    "request_timeout_sec": 30,
    "login_timeout_sec": 120,
    "media_timeout_sec": 600,
    "max_upload_mb": 1024,
    "cookie_secure": False,
    "trusted_proxies": [],
    "open_browser": False,
    "backend_ca_file": "",
    "backend_verify_ssl": True,
}

KNOWN_KEYS = set(DEFAULT_CONFIG)

ENV_MAP = {
    "backend_url": "MW_BACKEND_URL",
    "host": "MW_HOST",
    "port": "MW_PORT",
    "session_ttl_hours": "MW_SESSION_TTL_HOURS",
    "login_timeout_sec": "MW_LOGIN_TIMEOUT_SEC",
    "max_upload_mb": "MW_MAX_UPLOAD_MB",
    "backend_ca_file": "MW_BACKEND_CA_FILE",
    "backend_verify_ssl": "MW_BACKEND_VERIFY_SSL",
}


class ConfigError(Exception):
    """配置文件不可用。"""


@dataclass
class Config:
    backend_url: str = str(DEFAULT_CONFIG["backend_url"])
    host: str = str(DEFAULT_CONFIG["host"])
    port: int = int(DEFAULT_CONFIG["port"])
    session_ttl_hours: float = float(DEFAULT_CONFIG["session_ttl_hours"])
    request_timeout_sec: float = float(DEFAULT_CONFIG["request_timeout_sec"])
    login_timeout_sec: float = float(DEFAULT_CONFIG["login_timeout_sec"])
    media_timeout_sec: float = float(DEFAULT_CONFIG["media_timeout_sec"])
    max_upload_mb: int = int(DEFAULT_CONFIG["max_upload_mb"])
    cookie_secure: bool = False
    trusted_proxies: list[str] = field(default_factory=list)
    open_browser: bool = False
    backend_ca_file: str = ""
    backend_verify_ssl: bool = True
    path: Path = field(default=Path("config.json"))
    backend_base: str = field(default="", init=False)

    def __post_init__(self) -> None:
        self.backend_url = normalize_backend_url(self.backend_url)
        parsed = urlparse(self.backend_url)
        if parsed.scheme not in ("http", "https"):
            raise ConfigError("backend_url 必须以 http:// 或 https:// 开头")
        if not parsed.netloc:
            raise ConfigError("backend_url 缺少主机名，例如 http://127.0.0.1:8000")
        self.backend_base = self.backend_url.rstrip("/")
        if not 1 <= int(self.port) <= 65535:
            raise ConfigError("port 必须在 1-65535 之间")
        if self.session_ttl_hours <= 0:
            raise ConfigError("session_ttl_hours 必须大于 0")
        if self.request_timeout_sec <= 0:
            raise ConfigError("request_timeout_sec 必须大于 0")
        if self.login_timeout_sec <= 0:
            raise ConfigError("login_timeout_sec 必须大于 0")
        if not 1 <= int(self.max_upload_mb) <= 1024:
            raise ConfigError("max_upload_mb 必须在 1-1024 之间（后端单文件上限 1GB）")
        self.port = int(self.port)
        self.max_upload_mb = int(self.max_upload_mb)
        self.session_ttl_hours = float(self.session_ttl_hours)
        self.request_timeout_sec = float(self.request_timeout_sec)
        self.login_timeout_sec = float(self.login_timeout_sec)
        self.media_timeout_sec = float(self.media_timeout_sec)
        self.cookie_secure = bool(self.cookie_secure)
        self.open_browser = bool(self.open_browser)
        self.backend_ca_file = str(self.backend_ca_file or "").strip()
        self.backend_verify_ssl = bool(self.backend_verify_ssl)
        if self.backend_ca_file:
            candidate = Path(self.backend_ca_file).expanduser()
            if not candidate.is_absolute():
                candidate = self.path.parent / candidate
            try:
                candidate = candidate.resolve()
            except OSError:
                pass
            if not candidate.exists():
                raise ConfigError(f"backend_ca_file 不存在：{candidate}")
            self.backend_ca_file = str(candidate)

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def session_ttl_seconds(self) -> int:
        return int(self.session_ttl_hours * 3600)

    def api_url(self, path: str) -> str:
        """业务接口前缀在 /api/v1 下。"""
        return f"{self.backend_base}/api/v1{path}"

    def root_url(self, path: str) -> str:
        """健康检查、媒体、说明页在根路径。"""
        return f"{self.backend_base}{path}"


def normalize_backend_url(raw: str) -> str:
    """去掉误粘进来的接口前缀，避免拼出 /api/v1/api/v1。"""
    text = (raw or "").strip().rstrip("/")
    for suffix in ("/api/v1", "/api"):
        if text.endswith(suffix):
            text = text[: -len(suffix)]
            break
    return text


def _coerce(key: str, value: object):
    default = DEFAULT_CONFIG[key]
    if isinstance(default, list):
        if isinstance(value, str):
            return [item.strip() for item in value.split(",") if item.strip()]
        if isinstance(value, list) and all(isinstance(item, str) for item in value):
            return list(value)
        raise ConfigError(f"{key} 必须是字符串数组，例如 [\"127.0.0.1\"]")
    if isinstance(default, bool):
        if isinstance(value, bool):
            return value
        if isinstance(value, str):
            lowered = value.strip().lower()
            if lowered in ("1", "true", "yes", "on"):
                return True
            if lowered in ("0", "false", "no", "off"):
                return False
        raise ConfigError(f"{key} 必须是布尔值 true/false")
    if isinstance(default, int):
        try:
            return int(value)
        except (TypeError, ValueError) as exc:
            raise ConfigError(f"{key} 必须是整数") from exc
    if isinstance(default, float):
        try:
            return float(value)
        except (TypeError, ValueError) as exc:
            raise ConfigError(f"{key} 必须是数字") from exc
    return str(value)


def load_config(path: Path, overrides: dict | None = None) -> Config:
    """读取配置；文件不存在时按默认值生成，缺键补写但不改已有值。"""
    path = Path(path).expanduser().resolve()
    raw: dict = {}
    if path.exists():
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ConfigError(f"{path} 不是合法 JSON：{exc}") from exc
        if not isinstance(raw, dict):
            raise ConfigError(f"{path} 的顶层必须是对象")
        unknown = sorted(set(raw) - KNOWN_KEYS)
        if unknown:
            print(f"[config] 忽略未知配置项：{', '.join(unknown)}")
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            json.dumps(DEFAULT_CONFIG, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"[config] 已生成默认配置：{path}")

    merged = dict(DEFAULT_CONFIG)
    for key in KNOWN_KEYS:
        if key in raw:
            merged[key] = _coerce(key, raw[key])

    for key, env_name in ENV_MAP.items():
        env_value = os.environ.get(env_name)
        if env_value not in (None, ""):
            merged[key] = _coerce(key, env_value)

    for key, value in (overrides or {}).items():
        if value is not None and key in KNOWN_KEYS:
            merged[key] = _coerce(key, value)

    cfg = Config(path=path, **merged)

    missing = sorted(KNOWN_KEYS - set(raw))
    if missing and path.exists():
        try:
            doc = json.loads(path.read_text(encoding="utf-8")) or {}
            if isinstance(doc, dict):
                for key in missing:
                    doc[key] = merged[key]
                path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                print(f"[config] 已补写默认项：{', '.join(missing)}")
        except (OSError, json.JSONDecodeError) as exc:
            print(f"[config] 补写配置失败（不影响运行）：{exc}")
    return cfg
