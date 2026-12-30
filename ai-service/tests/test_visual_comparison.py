from __future__ import annotations

from app.core.config import Settings
from app.modules.comparison.visual_comparison import compare_document_visuals
from app.utils.file_validation import validate_document_bytes
from tests.synthetic_docs import (
    SyntheticCertificate,
    build_digital_pdf,
    build_scanned_pdf_from_digital,
)


def _doc(content: bytes, name: str = "cert.pdf"):
    return validate_document_bytes(content, name, "application/pdf", 15 * 1024 * 1024)


def test_identical_pdfs_high_ssim_no_suspicious_regions() -> None:
    pdf = build_digital_pdf()
    result = compare_document_visuals(_doc(pdf, "up.pdf"), _doc(pdf, "orig.pdf"), Settings())
    assert result.status == "COMPLETED"
    assert result.overall_ssim_score is not None
    assert result.overall_ssim_score >= 0.99
    assert result.suspicious_regions == []


def test_tampered_cgpa_detected_as_visual_difference_region() -> None:
    orig_pdf = build_digital_pdf(SyntheticCertificate(cgpa="8.45"))
    tampered_pdf = build_digital_pdf(SyntheticCertificate(cgpa="9.85"))
    result = compare_document_visuals(
        _doc(tampered_pdf, "tampered.pdf"),
        _doc(orig_pdf, "orig.pdf"),
        Settings(),
        include_diff_map=True,
    )
    assert result.status == "COMPLETED"
    assert len(result.suspicious_regions) >= 1
    assert result.pages[0].diff_map_base64 is not None


def test_compressed_and_rotated_or_cropped_scan_aligns() -> None:
    orig_pdf = build_digital_pdf()
    scanned = build_scanned_pdf_from_digital(
        orig_pdf, dpi=140, jpeg_quality=50, rotate_deg=2.0, crop_ratio=0.02
    )
    result = compare_document_visuals(
        _doc(scanned, "scan.pdf"), _doc(orig_pdf, "orig.pdf"), Settings()
    )
    assert result.status == "COMPLETED"
    assert result.pages[0].compared is True
    assert result.pages[0].alignment_method in {"orb_homography", "ecc_euclidean", "resize_fallback"}
    assert result.overall_ssim_score is not None
    assert result.overall_ssim_score > 0.70


def test_poor_quality_blurred_scan_handled_gracefully() -> None:
    orig_pdf = build_digital_pdf()
    poor_scan = build_scanned_pdf_from_digital(
        orig_pdf, dpi=90, jpeg_quality=30, blur_ksize=5
    )
    result = compare_document_visuals(
        _doc(poor_scan, "blurry.pdf"), _doc(orig_pdf, "orig.pdf"), Settings()
    )
    assert result.status == "COMPLETED"
    assert result.pages[0].compared is True


def test_multipage_page_count_mismatch_returns_partial() -> None:
    single = build_digital_pdf(multipage=False)
    multi = build_digital_pdf(multipage=True)
    result = compare_document_visuals(
        _doc(single, "single.pdf"), _doc(multi, "multi.pdf"), Settings()
    )
    assert result.status == "PARTIAL"
    assert any("Page count mismatch" in w for w in result.warnings)

