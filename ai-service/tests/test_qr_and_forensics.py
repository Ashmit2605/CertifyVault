from __future__ import annotations

import hashlib
import tempfile
from pathlib import Path

import cv2
import numpy as np
import pymupdf as fitz

from app.core.config import Settings
from app.modules.ocr.pdf_forensics import analyze_image_forensics, analyze_pdf_forensics
from app.modules.ocr.qr_detector import detect_qr_codes_in_pdf
from tests.synthetic_docs import build_digital_pdf


def test_pdf_forensics_detects_editing_producer_and_incremental_updates() -> None:
    base_pdf = build_digital_pdf()
    # Set suspicious metadata producer and append an incremental EOF marker
    doc = fitz.open(stream=base_pdf, filetype="pdf")
    doc.set_metadata(
        {
            "producer": "Adobe Photoshop CC 2024",
            "creator": "Photoshop",
            "creationDate": "D:20260101100000Z",
            "modDate": "D:20260105143000Z",
        }
    )
    edited_bytes = doc.tobytes(deflate=True) + b"\n% incremental edit\n%%EOF\n"
    doc.close()

    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
        tmp.write(edited_bytes)
        tmp_path = Path(tmp.name)
    try:
        forensics = analyze_pdf_forensics(edited_bytes, tmp_path, Settings())
    finally:
        tmp_path.unlink(missing_ok=True)

    assert forensics.suspicious_producer_detected is True
    assert forensics.suspicious_producer_match == "photoshop"
    assert forensics.modified_after_creation is True
    assert forensics.has_incremental_updates is True
    assert forensics.eof_marker_count >= 2
    assert len(forensics.flags) >= 2


def test_pdf_forensics_rejects_malformed_fake_signature_bytes() -> None:
    base_pdf = build_digital_pdf()
    # Malformed trailing comment bytes must NOT be trusted as a valid cryptographic signature
    tampered_bytes = (
        base_pdf
        + b"\n% /Type /Sig /SubFilter /adbe.pkcs7.detached /Name (Fake Signer) "
        + b"/ByteRange [0 100 120 50] "
        + b"A" * 200
        + b"\n%%EOF\n"
    )
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
        tmp.write(tampered_bytes)
        tmp_path = Path(tmp.name)
    try:
        forensics = analyze_pdf_forensics(tampered_bytes, tmp_path, Settings())
    finally:
        tmp_path.unlink(missing_ok=True)

    assert forensics.has_incremental_updates is True
    assert forensics.digital_signature_overall_status in {"VALIDATION_UNAVAILABLE", "INVALID"}
    assert forensics.digital_signatures_present is False


def test_image_forensics_returns_ela_metrics() -> None:
    img = np.full((200, 300, 3), 240, dtype=np.uint8)
    cv2.putText(img, "Certificate", (20, 100), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (20, 20, 20), 2)
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    assert ok
    forensics = analyze_image_forensics(buf.tobytes())
    assert forensics.document_kind == "image"
    assert forensics.ela_mean_error is not None
    assert forensics.ela_max_error is not None


def test_qr_detector_handles_pdf_without_qr() -> None:
    pdf = build_digital_pdf()
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as tmp:
        tmp.write(pdf)
        tmp_path = Path(tmp.name)
    try:
        qrs = detect_qr_codes_in_pdf(tmp_path, Settings())
    finally:
        tmp_path.unlink(missing_ok=True)
    assert isinstance(qrs, list)
    assert len(qrs) == 0


def test_qr_detector_sha256_helper_matches_standard_hash() -> None:
    sample = "https://certifyvault.example/credentials/CV-2026-TEST0001"
    expected = hashlib.sha256(sample.encode("utf-8")).hexdigest()
    from app.modules.ocr.qr_detector import _sha256_hex

    assert _sha256_hex(sample) == expected

