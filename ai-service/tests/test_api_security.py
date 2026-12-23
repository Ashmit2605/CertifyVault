from __future__ import annotations

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from tests.conftest import TEST_TOKEN, FakeOCREngine
from tests.synthetic_docs import build_digital_pdf


def test_health_endpoint_reports_engine_status(client: TestClient) -> None:
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["ocr_engine"]["initialized"] is True
    assert body["ocr_engine"]["model_available"] is True


def test_ocr_endpoint_rejects_missing_or_wrong_token(client: TestClient) -> None:
    pdf = build_digital_pdf()
    resp_missing = client.post(
        "/api/v1/ocr/analyze",
        files={"file": ("cert.pdf", pdf, "application/pdf")},
    )
    assert resp_missing.status_code == 401

    resp_wrong = client.post(
        "/api/v1/ocr/analyze",
        headers={"Authorization": "Bearer wrong-token"},
        files={"file": ("cert.pdf", pdf, "application/pdf")},
    )
    assert resp_wrong.status_code == 401


def test_ocr_endpoint_fails_closed_when_token_unconfigured() -> None:
    settings = Settings(environment="production", service_token="", ocr_enabled=False)
    app = create_app(settings=settings, ocr_engine=FakeOCREngine(ready=False))
    with TestClient(app) as tc:
        pdf = build_digital_pdf()
        resp = tc.post(
            "/api/v1/ocr/analyze",
            headers={"Authorization": f"Bearer {TEST_TOKEN}"},
            files={"file": ("cert.pdf", pdf, "application/pdf")},
        )
        assert resp.status_code == 503


def test_ocr_endpoint_rejects_invalid_and_oversized_uploads(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    # Executable pretending to be PDF
    bad_pdf = client.post(
        "/api/v1/ocr/analyze",
        headers=auth_headers,
        files={"file": ("evil.pdf", b"MZ\x90\x00not-a-pdf", "application/pdf")},
    )
    assert bad_pdf.status_code == 415

    # Empty file
    empty = client.post(
        "/api/v1/ocr/analyze",
        headers=auth_headers,
        files={"file": ("empty.pdf", b"", "application/pdf")},
    )
    assert empty.status_code == 400

    # Malformed PDF with valid header
    malformed = client.post(
        "/api/v1/ocr/analyze",
        headers=auth_headers,
        files={"file": ("broken.pdf", b"%PDF-1.4 garbage bytes", "application/pdf")},
    )
    assert malformed.status_code == 400

    # Oversized (>5MB limit in test fixture)
    too_big = b"%PDF-1.4\n" + (b"0" * (5 * 1024 * 1024 + 100))
    oversized = client.post(
        "/api/v1/ocr/analyze",
        headers=auth_headers,
        files={"file": ("big.pdf", too_big, "application/pdf")},
    )
    assert oversized.status_code == 413


def test_x_service_token_header_accepted(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    pdf = build_digital_pdf()
    resp = client.post(
        "/api/v1/ocr/analyze",
        headers={"X-Service-Token": TEST_TOKEN},
        files={"file": ("cert.pdf", pdf, "application/pdf")},
    )
    assert resp.status_code == 200
    assert resp.json()["success"] is True

