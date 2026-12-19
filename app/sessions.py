"""内存会话：浏览器只拿 sid，访问令牌留在前端服务进程里。

access token 30 分钟、refresh token 7 天且每次刷新都轮换，
所以刷新必须串行：每个会话一把线程锁。
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field

from .security import random_token


@dataclass
class Session:
    sid: str
    csrf: str
    access_token: str
    refresh_token: str
    user: dict
    ip: str
    user_agent: str
    created_at: float
    expires_at: float
    access_expires_at: float
    last_login_at: str | None = None
    lock: threading.Lock = field(default_factory=threading.Lock)

    def expired(self, now: float | None = None) -> bool:
        return (now or time.time()) >= self.expires_at

    def touch(self, ttl_seconds: int) -> None:
        self.expires_at = time.time() + ttl_seconds


class SessionStore:
    """进程内会话表；重启即失效，需要重新登录。"""

    def __init__(self, ttl_seconds: int) -> None:
        self.ttl_seconds = ttl_seconds
        self._items: dict[str, Session] = {}
        self._guard = threading.Lock()

    def create(
        self,
        *,
        user: dict,
        tokens: dict,
        ip: str,
        user_agent: str,
    ) -> Session:
        self.purge()
        now = time.time()
        expires_in = float(tokens.get("expires_in") or 1800)
        session = Session(
            sid=random_token(24),
            csrf=random_token(24),
            access_token=tokens["access_token"],
            refresh_token=tokens["refresh_token"],
            user=user,
            ip=ip,
            user_agent=user_agent[:255],
            created_at=now,
            expires_at=now + self.ttl_seconds,
            access_expires_at=now + max(expires_in - 30, 30),
        )
        with self._guard:
            self._items[session.sid] = session
        return session

    def get(self, sid: str) -> Session | None:
        with self._guard:
            session = self._items.get(sid)
            if session is None:
                return None
            if session.expired():
                self._items.pop(sid, None)
                return None
            return session

    def delete(self, sid: str) -> None:
        with self._guard:
            self._items.pop(sid, None)

    def purge(self) -> int:
        now = time.time()
        with self._guard:
            dead = [sid for sid, item in self._items.items() if item.expired(now)]
            for sid in dead:
                self._items.pop(sid, None)
        return len(dead)

    def count(self) -> int:
        with self._guard:
            return len(self._items)

    def update_tokens(self, session: Session, tokens: dict) -> None:
        session.access_token = tokens["access_token"]
        session.refresh_token = tokens.get("refresh_token", session.refresh_token)
        expires_in = float(tokens.get("expires_in") or 1800)
        session.access_expires_at = time.time() + max(expires_in - 30, 30)
        session.touch(self.ttl_seconds)

    def update_user(self, session: Session, user: dict) -> None:
        session.user = user
