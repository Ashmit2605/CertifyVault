from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.modules.ocr.schemas import TextBlock


class FakeOCREngine:
    """Fast deterministic mock OCR engine for unit/API tests."""

    def __init__(self, ready: bool = True, blocks: list[TextBlock] | None = None) -> None:
        self._ready = ready
        self._blocks = blocks if blocks is not None else []
        self.initialized = False

    def initialize(self) -> None:
        self.initialized = True

    @property
    def is_ready(self) -> bool:
        return self._ready

    def status(self) -> dict:
        return {
            "enabled": True,
            "initialized": self.initialized,
            "model_available": self._ready,
            "provider": "paddleocr-mock",
            "device": "cpu",
            "error": None if self._ready else "Mock engine unavailable",
        }

    def recognize(self, image_bgr) -> list[TextBlock]:
        if not self._ready:
            from app.modules.ocr.engine import OCREngineError
            raise OCREngineError("Mock engine unavailable")
        return list(self._blocks)


TEST_TOKEN = "test-internal-service-token-12345"


@pytest.fixture
def test_settings() -> Settings:
    return Settings(
        environment="test",
        service_token=TEST_TOKEN,
        ocr_enabled=True,
        max_file_size_bytes=5 * 1024 * 1024,
        max_pdf_pages=10,
    )


@pytest.fixture
def fake_engine() -> FakeOCREngine:
    return FakeOCREngine(ready=True)


@pytest.fixture
def client(test_settings: Settings, fake_engine: FakeOCREngine) -> TestClient:
    app = create_app(settings=test_settings, ocr_engine=fake_engine)
    with TestClient(app) as tc:
        yield tc


@pytest.fixture
def auth_headers() -> dict[str, str]:
    return {"Authorization": f"Bearer {TEST_TOKEN}"}

