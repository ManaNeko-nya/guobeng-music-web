"""会话签名、CSRF 令牌与客户端地址判定。

这里只做前端的会话安全；真正的业务权限一律由后端判定。
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import secrets


def random_token(length: int = 32) -> str:
    return secrets.token_urlsafe(length)


def sign(value: str, secret: bytes) -> str:
    digest = hmac.new(secret, value.encode("utf-8"), hashlib.sha256).hexdigest()
    return digest[:32]


def verify(value: str, signature: str, secret: bytes) -> bool:
    return hmac.compare_digest(sign(value, secret), signature)


def is_local_ip(raw: str) -> bool:
    """仅用于界面提示，例如「当前是本机访问」。"""
    try:
        address = ipaddress.ip_address(raw)
    except ValueError:
        return False
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
        address = address.ipv4_mapped
    return address.is_loopback


def trusted_proxy(peer: str, entries: list[str]) -> bool:
    """只有显式配置的代理才采信 X-Forwarded-For，否则任何人都能伪造本机地址。"""
    if not entries:
        return False
    try:
        address = ipaddress.ip_address(peer)
    except ValueError:
        return False
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped:
        address = address.ipv4_mapped
    for entry in entries:
        try:
            if "/" in entry:
                if address in ipaddress.ip_network(entry, strict=False):
                    return True
            elif address == ipaddress.ip_address(entry):
                return True
        except ValueError:
            continue
    return False


def resolve_client_ip(peer: str, forwarded: str, proxies: list[str]) -> str:
    """算出真实的客户端地址。

    默认只信任直连地址；只有 trusted_proxies 里列出的代理才读 XFF 的最右一跳。
    """
    if not trusted_proxy(peer, proxies):
        return peer
    for candidate in reversed([part.strip() for part in forwarded.split(",") if part.strip()]):
        try:
            ipaddress.ip_address(candidate)
        except ValueError:
            continue
        return candidate
    return peer
