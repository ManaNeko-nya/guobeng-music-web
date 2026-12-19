"""API 蓝图：只做参数搬运与响应封装，业务逻辑在 services 层。"""

from __future__ import annotations

from flask import Flask


def register_blueprints(app: Flask) -> None:
    from .accounts import bp as accounts_bp
    from .community import bp as community_bp
    from .library import bp as library_bp
    from .media import bp as media_bp
    from .system import bp as system_bp
    from .uploads import bp as uploads_bp

    for blueprint in (accounts_bp, library_bp, community_bp, uploads_bp, media_bp, system_bp):
        app.register_blueprint(blueprint)
