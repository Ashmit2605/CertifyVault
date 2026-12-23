from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from dotenv import load_dotenv
from fastapi import FastAPI

from app.api.comparison import router as comparison_router
from app.api.health import router as health_router
from app.api.ocr import router as ocr_router
from app.core.config import Settings, get_settings
from app.modules.ocr.engine import PaddleOCREngine
from app.modules.ocr.table_extractor import PPStructureTableExtractor
from app.services.comparison_service import ComparisonService
from app.services.ocr_service import OCRService

load_dotenv()


def _configure_logging(level: str) -> None:
    logging.basicConfig(
        level=getattr(logging, level, logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s - %(message)s",
    )


def create_app(
    settings: Settings | None = None,
    ocr_engine: PaddleOCREngine | None = None,
) -> FastAPI:
    runtime_settings = settings or get_settings()
    _configure_logging(runtime_settings.log_level)

    engine = ocr_engine or PaddleOCREngine(runtime_settings)
    table_extractor = PPStructureTableExtractor(runtime_settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Initialize OCR models (and optional PPStructureV3) exactly once at startup
        engine.initialize()
        if runtime_settings.enable_ppstructure:
            table_extractor.initialize()
        yield

    app = FastAPI(
        title=runtime_settings.app_name,
        version=runtime_settings.app_version,
        docs_url="/docs" if runtime_settings.environment != "production" else None,
        redoc_url=None,
        lifespan=lifespan,
    )

    app.state.settings = runtime_settings
    app.state.ocr_engine = engine
    app.state.ocr_service = OCRService(engine, runtime_settings, table_extractor=table_extractor)
    app.state.comparison_service = ComparisonService(runtime_settings)

    app.include_router(health_router, prefix="/api/v1")
    app.include_router(ocr_router, prefix="/api/v1")
    app.include_router(comparison_router, prefix="/api/v1")

    return app


app = create_app()

