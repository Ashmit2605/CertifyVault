from __future__ import annotations

from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app
from app.modules.ocr.schemas import TextBlock
from tests.conftest import TEST_TOKEN, FakeOCREngine
from tests.synthetic_docs import (
    SyntheticCertificate,
    build_digital_pdf,
    build_scanned_pdf_from_digital,
)


def test_digital_pdf_extracts_all_academic_fields_without_ocr(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    pdf = build_digital_pdf(SyntheticCertificate(), multipage=True)
    resp = client.post(
        "/api/v1/ocr/analyze",
        headers=auth_headers,
        files={"file": ("marksheet.pdf", pdf, "application/pdf")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["success"] is True
    assert data["document"]["format"] == "pdf"
    assert data["document"]["page_count"] == 2
    assert all(p["extraction_method"] == "text_layer" for p in data["pages"])

    ext = data["extraction"]
    assert ext["student_name"]["value"] == "Rahul Sharma"
    assert ext["prn"]["value"] == "PRN202612345"
    assert ext["institution_name"]["value"] == "ABC College of Engineering"
    assert ext["university_name"]["value"] == "State Technical University"
    assert ext["course"]["value"] == "B.Tech Computer Engineering"
    assert ext["department"]["value"] == "Computer Engineering"
    assert ext["semester"]["value"] == 6
    assert ext["academic_year"]["value"] == "2025-2026"
    assert ext["issue_date"]["value"] == "2026-06-15"
    assert ext["certificate_number"]["value"] == "CERT-2026-9001"
    assert ext["certificate_id"]["value"] == "CV-2026-TEST0001"
    assert ext["total_marks"]["value"] == 425
    assert ext["max_total_marks"]["value"] == 500
    assert ext["percentage"]["value"] == 85.0
    assert ext["sgpa"]["value"] == 8.6
    assert ext["cgpa"]["value"] == 8.45
    assert ext["result_status"]["value"] == "PASS"
    assert ext["authorized_signatory"]["value"] == "Dr. Meera Kulkarni"
    assert len(ext["subjects"]) == 5


def test_scanned_pdf_triggers_ocr_engine() -> None:
    digital = build_digital_pdf()
    scanned = build_scanned_pdf_from_digital(digital, dpi=110, jpeg_quality=55)

    ocr_blocks = [
        TextBlock(text="Student Name: Rahul Sharma", bbox=[[10, 10], [200, 10], [200, 30], [10, 30]], confidence=0.96, source="ocr"),
        TextBlock(text="PRN: PRN202612345", bbox=[[10, 40], [200, 40], [200, 60], [10, 60]], confidence=0.95, source="ocr"),
        TextBlock(text="CGPA: 8.45", bbox=[[10, 70], [150, 70], [150, 90], [10, 90]], confidence=0.94, source="ocr"),
    ]
    engine = FakeOCREngine(ready=True, blocks=ocr_blocks)
    settings = Settings(environment="test", service_token=TEST_TOKEN)
    app = create_app(settings=settings, ocr_engine=engine)
    with TestClient(app) as tc:
        resp = tc.post(
            "/api/v1/ocr/analyze",
            headers={"Authorization": f"Bearer {TEST_TOKEN}"},
            files={"file": ("scan.pdf", scanned, "application/pdf")},
        )
    assert resp.status_code == 200
    body = resp.json()
    assert body["pages"][0]["extraction_method"] == "ocr"
    assert body["extraction"]["student_name"]["value"] == "Rahul Sharma"
    assert body["extraction"]["prn"]["value"] == "PRN202612345"
    assert body["extraction"]["cgpa"]["value"] == 8.45


def test_ocr_failure_returns_503_for_scanned_document() -> None:
    scanned = build_scanned_pdf_from_digital(build_digital_pdf(), dpi=100, jpeg_quality=50)
    engine = FakeOCREngine(ready=False)
    settings = Settings(environment="test", service_token=TEST_TOKEN)
    app = create_app(settings=settings, ocr_engine=engine)
    with TestClient(app) as tc:
        resp = tc.post(
            "/api/v1/ocr/analyze",
            headers={"Authorization": f"Bearer {TEST_TOKEN}"},
            files={"file": ("scan.pdf", scanned, "application/pdf")},
        )
    assert resp.status_code == 503

