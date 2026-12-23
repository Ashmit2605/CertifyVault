from __future__ import annotations

from app.modules.comparison.field_comparison import compare_extractions
from app.modules.ocr.schemas import AcademicExtraction, ExtractedField, SubjectResult


def _base_extraction() -> AcademicExtraction:
    return AcademicExtraction(
        student_name=ExtractedField(value="Rahul Sharma", confidence=0.98),
        prn=ExtractedField(value="PRN-2026-12345", confidence=0.97),
        institution_name=ExtractedField(value="ABC College of Engineering", confidence=0.96),
        university_name=ExtractedField(value="State Technical University", confidence=0.96),
        course=ExtractedField(value="B.Tech Computer Engineering", confidence=0.95),
        department=ExtractedField(value="Computer Engineering", confidence=0.95),
        semester=ExtractedField(value=6, confidence=0.99),
        academic_year=ExtractedField(value="2025-2026", confidence=0.98),
        issue_date=ExtractedField(value="2026-06-15", confidence=0.98),
        certificate_number=ExtractedField(value="CERT-2026-9001", confidence=0.98),
        total_marks=ExtractedField(value=425, confidence=0.98),
        percentage=ExtractedField(value=85.0, confidence=0.98),
        sgpa=ExtractedField(value=8.6, confidence=0.98),
        cgpa=ExtractedField(value=8.45, confidence=0.98),
        result_status=ExtractedField(value="PASS", confidence=0.99),
        subjects=[
            SubjectResult(subject_code="CS601", subject_name="Operating Systems", marks_obtained=85, max_marks=100, grade="A+", confidence=0.98),
            SubjectResult(subject_code="CS602", subject_name="Computer Networks", marks_obtained=82, max_marks=100, grade="A", confidence=0.98),
        ],
    )


def test_exact_match_and_date_format_normalization() -> None:
    original = _base_extraction()
    uploaded = _base_extraction()
    uploaded.issue_date = ExtractedField(value="15 June 2026", confidence=0.97)
    uploaded.prn = ExtractedField(value="prn 2026 12345", confidence=0.97)
    uploaded.semester = ExtractedField(value="VI", confidence=0.96)
    uploaded.academic_year = ExtractedField(value="2025-26", confidence=0.96)
    uploaded.student_name = ExtractedField(value="  Rahul   Sharma ", confidence=0.98)

    fields, subjects, summary = compare_extractions(uploaded, original)
    assert fields["issue_date"].status == "MATCH"
    assert fields["prn"].status == "MATCH"
    assert fields["semester"].status == "MATCH"
    assert fields["academic_year"].status == "MATCH"
    assert fields["student_name"].status == "MATCH"
    assert fields["subjects"].status == "MATCH"
    assert summary["MISMATCH"] == 0
    assert all(s.status == "MATCH" for s in subjects)


def test_detects_modified_student_name() -> None:
    orig = _base_extraction()
    up = _base_extraction()
    up.student_name = ExtractedField(value="Rohan Sharma", confidence=0.98)
    fields, _, _ = compare_extractions(up, orig)
    assert fields["student_name"].status == "MISMATCH"


def test_detects_modified_prn() -> None:
    orig = _base_extraction()
    up = _base_extraction()
    up.prn = ExtractedField(value="PRN-2026-12346", confidence=0.98)
    fields, _, _ = compare_extractions(up, orig)
    assert fields["prn"].status == "MISMATCH"


def test_detects_modified_cgpa() -> None:
    orig = _base_extraction()
    up = _base_extraction()
    up.cgpa = ExtractedField(value=8.95, confidence=0.98)
    fields, _, _ = compare_extractions(up, orig)
    assert fields["cgpa"].status == "MISMATCH"


def test_detects_altered_subject_marks() -> None:
    orig = _base_extraction()
    up = _base_extraction()
    up.subjects[0].marks_obtained = 95
    fields, subjects, _ = compare_extractions(up, orig)
    assert fields["subjects"].status == "MISMATCH"
    assert any(s.subject_key == "CS601" and s.status == "MISMATCH" for s in subjects)


def test_detects_changed_issue_date() -> None:
    orig = _base_extraction()
    up = _base_extraction()
    up.issue_date = ExtractedField(value="2026-07-15", confidence=0.99)
    fields, _, _ = compare_extractions(up, orig)
    assert fields["issue_date"].status == "MISMATCH"


def test_low_confidence_difference_returns_inconclusive() -> None:
    orig = _base_extraction()
    up = _base_extraction()
    up.cgpa = ExtractedField(value=8.48, confidence=0.45)
    fields, _, _ = compare_extractions(up, orig)
    assert fields["cgpa"].status == "INCONCLUSIVE"

