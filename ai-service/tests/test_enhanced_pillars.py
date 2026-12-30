from __future__ import annotations

import tempfile
from pathlib import Path

import cv2
import numpy as np
import pymupdf as fitz

from app.core.config import Settings
from app.modules.comparison.template_comparison import compare_layout_against_template
from app.modules.ocr.pdf_forensics import analyze_image_forensics, analyze_pdf_fonts_and_spans
from app.modules.ocr.pdf_signature_validator import validate_pdf_digital_signatures
from app.modules.ocr.schemas import AcademicExtraction, ExtractedField
from app.modules.ocr.signature_stamp_detector import (
    analyze_signatures_and_stamps,
    compute_patch_similarity,
)
from app.modules.ocr.table_extractor import (
    extract_subjects_from_table_rows,
    parse_html_table_rows,
)
from app.modules.ocr.vlm_fallback import ConditionalVLMFallback
from tests.synthetic_docs import build_digital_pdf


def test_ppstructure_html_table_parser_extracts_component_marks() -> None:
    html = """
    <table>
      <tr><th>Code</th><th>Subject</th><th>Internal</th><th>External</th><th>Practical</th><th>Max</th><th>Obtained</th><th>Credits</th><th>Grade</th></tr>
      <tr><td>CS601</td><td>Operating Systems</td><td>25</td><td>55</td><td>10</td><td>100</td><td>90</td><td>4</td><td>O</td></tr>
      <tr><td>CS602</td><td>Networks</td><td>20</td><td>50</td><td>0</td><td>100</td><td>70</td><td>3</td><td>A</td></tr>
    </table>
    """
    rows = parse_html_table_rows(html)
    subjects = extract_subjects_from_table_rows(rows, page_number=1)
    assert len(subjects) == 2
    assert subjects[0].subject_code == "CS601"
    assert subjects[0].internal_marks == 25.0
    assert subjects[0].external_marks == 55.0
    assert subjects[0].practical_marks == 10.0
    assert subjects[0].marks_obtained == 90.0
    assert subjects[0].credits == 4.0
    assert subjects[0].grade == "O"


def test_vlm_fallback_disabled_by_default_and_never_overwrites_high_conf() -> None:
    class MockProvider:
        name = "mock_vlm"

        def extract_missing_fields(self, pages, current):
            return {
                "student_name": ExtractedField(value="Wrong Overwrite", confidence=0.9),
                "course": ExtractedField(value="B.Tech CSE", confidence=0.8),
            }

    ext = AcademicExtraction(
        student_name=ExtractedField(value="Rahul Sharma", confidence=0.95),
        prn=ExtractedField(value="PRN1", confidence=0.95),
    )

    disabled = ConditionalVLMFallback(Settings(enable_vlm_fallback=False), provider=MockProvider())
    out_disabled, warns_disabled = disabled.apply([], ext, 0.4)
    assert out_disabled.course.value is None
    assert warns_disabled == []

    enabled = ConditionalVLMFallback(
        Settings(enable_vlm_fallback=True, vlm_fallback_confidence_threshold=0.65),
        provider=MockProvider(),
    )
    out_enabled, warns_enabled = enabled.apply([], ext, 0.90)
    # High-confidence student_name must NOT be overwritten
    assert out_enabled.student_name.value == "Rahul Sharma"
    # Missing course IS filled
    assert out_enabled.course.value == "B.Tech CSE"
    assert len(warns_enabled) == 1


def test_pyhanko_reports_unsigned_for_plain_pdf() -> None:
    pdf = build_digital_pdf()
    sigs, overall, _notes = validate_pdf_digital_signatures(pdf, Settings())
    assert sigs == []
    assert overall == "UNSIGNED"


def test_signature_and_stamp_detection_and_patch_comparison() -> None:
    canvas = np.full((800, 600, 3), 255, dtype=np.uint8)
    # Draw synthetic dark cursive-like signature in lower region
    cv2.polylines(
        canvas,
        [np.array([[100, 660], [140, 640], [170, 675], [220, 645], [270, 668]])],
        False,
        (20, 20, 20),
        3,
    )
    # Draw synthetic blue circular stamp
    cv2.circle(canvas, (450, 640), 55, (180, 50, 30), 4)
    cv2.circle(canvas, (450, 640), 40, (180, 50, 30), 2)

    ref_sig = canvas[625:690, 90:285].copy()
    ref_stamp = canvas[575:705, 385:515].copy()

    same_sim = compute_patch_similarity(ref_sig, ref_sig)
    assert same_sim >= 0.95

    diff_sig = np.full_like(ref_sig, 255)
    cv2.line(diff_sig, (10, 10), (160, 50), (20, 20, 20), 4)
    diff_sim = compute_patch_similarity(diff_sig, ref_sig)
    assert diff_sim < same_sim

    analysis = analyze_signatures_and_stamps(
        [canvas],
        reference_signature_bgr=ref_sig,
        reference_stamp_bgr=ref_stamp,
        include_previews=True,
    )
    assert analysis.reference_comparison_performed is True
    assert analysis.stamp_status == "MATCH"


def test_spatial_ela_returns_heatmap_for_jpeg() -> None:
    img = np.full((240, 320, 3), 235, dtype=np.uint8)
    cv2.rectangle(img, (20, 20), (120, 100), (10, 80, 200), -1)
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
    assert ok
    forensics = analyze_image_forensics(buf.tobytes())
    assert forensics.ela_heatmap_base64 is not None
    assert len(forensics.ela_heatmap_base64) > 50


def test_font_span_analysis_detects_mixed_size_and_baseline_in_sensitive_line() -> None:
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((50, 100), "CGPA: ", fontsize=11, fontname="helv")
    # Tampered baseline shift + larger font size inside sensitive CGPA line
    page.insert_text((95, 105), "9.85", fontsize=15, fontname="helv")
    analysis = analyze_pdf_fonts_and_spans(doc)
    doc.close()
    assert analysis.analyzed is True
    assert len(analysis.anomalies) >= 1


def test_template_layout_comparison_flags_aspect_mismatch() -> None:
    layout = {
        "document": {"width": 842, "height": 595},  # landscape
        "pdfmeTemplate": {"basePdf": {"width": 842, "height": 595}, "schemas": [[]]},
    }
    portrait_page = [{"page_number": 1, "width": 595, "height": 842, "blocks": []}]
    res = compare_layout_against_template(layout, portrait_page)
    assert res.status == "DEVIATIONS_FOUND"
    assert res.dimension_match is False

