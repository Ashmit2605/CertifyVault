from __future__ import annotations

from fastapi import APIRouter, Request

from app.core.config import Settings
from app.modules.ocr.engine import PaddleOCREngine
from app.modules.ocr.schemas import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check(request: Request) -> HealthResponse:
    settings: Settings = request.app.state.settings
    ocr_engine: PaddleOCREngine = request.app.state.ocr_engine
    engine_status = ocr_engine.status()
    is_healthy = ocr_engine.is_ready or not settings.ocr_enabled
    return HealthResponse(
        status="ok" if is_healthy else "degraded",
        service=settings.app_name,
        version=settings.app_version,
        ocr_engine=engine_status,
    )

