from __future__ import annotations

import hmac
from fastapi import Header, HTTPException, Request, status

from app.core.config import Settings, get_settings


def _extract_presented_token(
    authorization: str | None,
    x_service_token: str | None,
) -> str | None:
    if authorization:
        parts = authorization.strip().split(None, 1)
        if len(parts) == 2 and parts[0].lower() == "bearer":
            return parts[1].strip()
    if x_service_token:
        return x_service_token.strip()
    return None


def verify_service_token(
    request: Request,
    authorization: str | None = Header(default=None),
    x_service_token: str | None = Header(default=None, alias="X-Service-Token"),
) -> None:
    """Authenticate internal calls from the CertifyVault Node.js backend.

    Fails closed when OCR_SERVICE_TOKEN is unset unless
    OCR_ALLOW_UNAUTHENTICATED_DEV=true is explicitly enabled outside production.
    """
    settings: Settings = getattr(request.app.state, "settings", None) or get_settings()

    if not settings.service_token:
        if settings.allow_unauthenticated_dev and settings.environment != "production":
            return
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Internal service authentication is not configured.",
        )

    presented = _extract_presented_token(authorization, x_service_token)
    if not presented or not hmac.compare_digest(
        presented.encode("utf-8"),
        settings.service_token.encode("utf-8"),
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal service token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

