from __future__ import annotations

import math
import re
from datetime import datetime
from difflib import SequenceMatcher
from typing import Any

from app.modules.comparison.schemas import (
    FieldComparisonResult,
    FieldMatchStatus,
    SubjectComparisonItem,
)
from app.modules.ocr.schemas import AcademicExtraction, ExtractedField, SubjectResult

COMPARED_SCALAR_FIELDS: tuple[str, ...] = (
    "student_name",
    "prn",
    "institution_name",
    "university_name",
    "course",
    "department",
    "semester",
    "examination_name",
    "academic_year",
    "certificate_number",
    "certificate_id",
    "issue_date",
    "total_marks",
    "max_total_marks",
    "percentage",
    "sgpa",
    "cgpa",
    "result_status",
    "authorized_signatory",
)

STRICT_NUMERIC_FIELDS = {"total_marks", "max_total_marks", "percentage", "sgpa", "cgpa"}
STRICT_ID_FIELDS = {"prn", "certificate_number", "certificate_id"}
DATE_FIELDS = {"issue_date"}
TEXT_FIELDS = {
    "student_name",
    "institution_name",
    "university_name",
    "course",
    "department",
    "examination_name",
    "result_status",
    "authorized_signatory",
}

_DATE_FORMATS = (
    "%Y-%m-%d",
    "%Y/%m/%d",
    "%d-%m-%Y",
    "%d/%m/%Y",
    "%d-%m-%y",
    "%d/%m/%y",
    "%d %B %Y",
    "%d %b %Y",
    "%B %d %Y",
    "%b %d %Y",
    "%d %B, %Y",
    "%d %b, %Y",
    "%B %d, %Y",
    "%b %d, %Y",
    "%m/%d/%Y",
    "%m-%d-%Y",
)

# Common OCR confusable punctuation normalization only (do NOT conflate academic values)
_LOW_CONFIDENCE_THRESHOLD = 0.65


def _collapse_ws(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def normalize_text(value: Any) -> str | None:
    if value is None:
        return None
    text = _collapse_ws(str(value))
    if not text:
        return None
    text = text.replace("\u2013", "-").replace("\u2014", "-").replace("\u2019", "'")
    # Strip trailing punctuation common in OCR lines
    text = text.strip(".,;: ")
    text = re.sub(r"\s*[-/]\s*", " ", text)
    return _collapse_ws(text).lower()


def normalize_identifier(value: Any) -> str | None:
    if value is None:
        return None
    text = _collapse_ws(str(value)).upper()
    if not text:
        return None
    # Strip spaces and separators around identifiers, preserving alphanumerics
    return re.sub(r"[\s\-_/]+", "", text)


def normalize_academic_year(value: Any) -> str | None:
    if value is None:
        return None
    text = _collapse_ws(str(value)).replace("\u2013", "-").replace("\u2014", "-")
    match = re.search(r"(\d{4})\s*[-/]\s*(\d{2,4})", text)
    if match:
        start, end = match.group(1), match.group(2)
        if len(end) == 2:
            end = f"{start[:2]}{end}"
        return f"{start}-{end}"
    year_match = re.search(r"\b(\d{4})\b", text)
    if year_match:
        return year_match.group(1)
    return text.lower() or None


def normalize_semester(value: Any) -> int | str | None:
    if value is None:
        return None
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    text = _collapse_ws(str(value)).upper()
    roman_map = {
        "I": 1,
        "II": 2,
        "III": 3,
        "IV": 4,
        "V": 5,
        "VI": 6,
        "VII": 7,
        "VIII": 8,
        "IX": 9,
        "X": 10,
    }
    digit_match = re.search(r"\b(\d{1,2})(?:ST|ND|RD|TH)?\b", text)
    if digit_match:
        return int(digit_match.group(1))
    roman_match = re.search(r"\b(X|IX|VIII|VII|VI|V|IV|III|II|I)\b", text)
    if roman_match:
        return roman_map[roman_match.group(1)]
    return text.lower() or None


def normalize_date(value: Any) -> str | None:
    if value is None:
        return None
    text = _collapse_ws(str(value)).replace(".", "").replace(",", ", ")
    text = _collapse_ws(text)
    if not text:
        return None
    for fmt in _DATE_FORMATS:
        try:
            parsed = datetime.strptime(text, fmt)
            return parsed.strftime("%Y-%m-%d")
        except ValueError:
            continue
    # Retry with ordinal suffixes removed (e.g., "15th June 2025")
    stripped = re.sub(r"\b(\d{1,2})(st|nd|rd|th)\b", r"\1", text, flags=re.IGNORECASE)
    for fmt in _DATE_FORMATS:
        try:
            parsed = datetime.strptime(stripped, fmt)
            return parsed.strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None


def normalize_number(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value) if math.isfinite(value) else None
    text = _collapse_ws(str(value)).replace(",", "").rstrip("%")
    match = re.search(r"-?\d+(?:\.\d+)?", text)
    if not match:
        return None
    try:
        num = float(match.group(0))
        return num if math.isfinite(num) else None
    except ValueError:
        return None


def _is_low_conf(conf: float | None) -> bool:
    return conf is not None and conf < _LOW_CONFIDENCE_THRESHOLD


def _compare_scalar_field(
    field_name: str,
    uploaded_field: ExtractedField,
    original_field: ExtractedField,
) -> FieldComparisonResult:
    up_val = uploaded_field.value
    or_val = original_field.value
    up_conf = uploaded_field.confidence
    or_conf = original_field.confidence

    if up_val is None and or_val is None:
        return FieldComparisonResult(
            uploaded=None,
            original=None,
            status="NOT_AVAILABLE",
            reason="Field not present in either document.",
        )
    if up_val is None or or_val is None:
        return FieldComparisonResult(
            uploaded=up_val,
            original=or_val,
            uploaded_confidence=up_conf,
            original_confidence=or_conf,
            status="INCONCLUSIVE",
            reason="Field missing from one of the documents.",
        )

    # Strict numeric fields (CGPA, SGPA, marks, percentage)
    if field_name in STRICT_NUMERIC_FIELDS:
        u_num = normalize_number(up_val)
        o_num = normalize_number(or_val)
        if u_num is None or o_num is None:
            return FieldComparisonResult(
                uploaded=up_val,
                original=or_val,
                uploaded_normalized=u_num,
                original_normalized=o_num,
                uploaded_confidence=up_conf,
                original_confidence=or_conf,
                status="INCONCLUSIVE",
                reason="Numeric value could not be reliably parsed.",
            )
        if math.isclose(u_num, o_num, abs_tol=1e-6):
            status: FieldMatchStatus = "MATCH"
            reason = "Numeric values match."
        elif _is_low_conf(up_conf) or _is_low_conf(or_conf):
            status = "INCONCLUSIVE"
            reason = "Numeric values differ, but OCR confidence is low; manual check recommended."
        else:
            status = "MISMATCH"
            reason = f"Numeric values differ ({u_num} vs {o_num})."
        return FieldComparisonResult(
            uploaded=up_val,
            original=or_val,
            uploaded_normalized=u_num,
            original_normalized=o_num,
            uploaded_confidence=up_conf,
            original_confidence=or_conf,
            status=status,
            reason=reason,
        )

    # Strict identifier fields (PRN, certificate number, certificate ID)
    if field_name in STRICT_ID_FIELDS:
        u_id = normalize_identifier(up_val)
        o_id = normalize_identifier(or_val)
        if u_id == o_id:
            status = "MATCH"
            reason = "Identifiers match exactly after formatting normalization."
        elif _is_low_conf(up_conf) or _is_low_conf(or_conf):
            status = "INCONCLUSIVE"
            reason = "Identifiers differ under low OCR confidence; manual review required."
        else:
            status = "MISMATCH"
            reason = "Identifiers do not match."
        return FieldComparisonResult(
            uploaded=up_val,
            original=or_val,
            uploaded_normalized=u_id,
            original_normalized=o_id,
            uploaded_confidence=up_conf,
            original_confidence=or_conf,
            status=status,
            reason=reason,
        )

    # Date fields
    if field_name in DATE_FIELDS:
        u_date = normalize_date(up_val)
        o_date = normalize_date(or_val)
        if u_date is None or o_date is None:
            # Fall back to exact normalized text if unparseable
            u_txt = normalize_text(up_val)
            o_txt = normalize_text(or_val)
            if u_txt == o_txt:
                return FieldComparisonResult(
                    uploaded=up_val,
                    original=or_val,
                    uploaded_normalized=u_txt,
                    original_normalized=o_txt,
                    uploaded_confidence=up_conf,
                    original_confidence=or_conf,
                    status="MATCH",
                    reason="Date strings match verbatim.",
                )
            return FieldComparisonResult(
                uploaded=up_val,
                original=or_val,
                uploaded_normalized=u_date or u_txt,
                original_normalized=o_date or o_txt,
                uploaded_confidence=up_conf,
                original_confidence=or_conf,
                status="INCONCLUSIVE",
                reason="Date format could not be unambiguously parsed.",
            )
        status = "MATCH" if u_date == o_date else "MISMATCH"
        return FieldComparisonResult(
            uploaded=up_val,
            original=or_val,
            uploaded_normalized=u_date,
            original_normalized=o_date,
            uploaded_confidence=up_conf,
            original_confidence=or_conf,
            status=status,
            reason="Normalized dates match." if status == "MATCH" else "Normalized dates differ.",
        )

    # Semester
    if field_name == "semester":
        u_sem = normalize_semester(up_val)
        o_sem = normalize_semester(or_val)
        if u_sem == o_sem:
            status = "MATCH"
            reason = "Semester matches."
        else:
            status = "MISMATCH"
            reason = "Semester differs."
        return FieldComparisonResult(
            uploaded=up_val,
            original=or_val,
            uploaded_normalized=u_sem,
            original_normalized=o_sem,
            uploaded_confidence=up_conf,
            original_confidence=or_conf,
            status=status,
            reason=reason,
        )

    # Academic year
    if field_name == "academic_year":
        u_year = normalize_academic_year(up_val)
        o_year = normalize_academic_year(or_val)
        status = "MATCH" if u_year == o_year else "MISMATCH"
        return FieldComparisonResult(
            uploaded=up_val,
            original=or_val,
            uploaded_normalized=u_year,
            original_normalized=o_year,
            uploaded_confidence=up_conf,
            original_confidence=or_conf,
            status=status,
            reason="Academic year matches." if status == "MATCH" else "Academic year differs.",
        )

    # General text fields
    u_txt = normalize_text(up_val)
    o_txt = normalize_text(or_val)
    if u_txt == o_txt:
        return FieldComparisonResult(
            uploaded=up_val,
            original=or_val,
            uploaded_normalized=u_txt,
            original_normalized=o_txt,
            uploaded_confidence=up_conf,
            original_confidence=or_conf,
            status="MATCH",
            reason="Normalized text matches.",
        )

    similarity = SequenceMatcher(None, u_txt or "", o_txt or "").ratio()
    # Minor OCR noise only flags INCONCLUSIVE (never silently MATCHes different text!)
    if similarity >= 0.88 and (_is_low_conf(up_conf) or _is_low_conf(or_conf)):
        status = "INCONCLUSIVE"
        reason = (
            f"Text is similar ({similarity:.2f}) with low OCR confidence; manual review advised."
        )
    else:
        status = "MISMATCH"
        reason = f"Text values differ (similarity={similarity:.2f})."

    return FieldComparisonResult(
        uploaded=up_val,
        original=or_val,
        uploaded_normalized=u_txt,
        original_normalized=o_txt,
        uploaded_confidence=up_conf,
        original_confidence=or_conf,
        status=status,
        reason=reason,
    )


def _subject_key(subject: SubjectResult) -> str:
    if subject.subject_code:
        code = normalize_identifier(subject.subject_code)
        if code:
            return code
    return normalize_text(subject.subject_name) or subject.subject_name.lower()


def compare_subjects(
    uploaded_subjects: list[SubjectResult],
    original_subjects: list[SubjectResult],
) -> list[SubjectComparisonItem]:
    if not uploaded_subjects and not original_subjects:
        return []

    up_map = {_subject_key(s): s for s in uploaded_subjects}
    or_map = {_subject_key(s): s for s in original_subjects}
    all_keys = sorted(set(up_map.keys()) | set(or_map.keys()))
    items: list[SubjectComparisonItem] = []

    for key in all_keys:
        u = up_map.get(key)
        o = or_map.get(key)
        if u is None and o is not None:
            items.append(
                SubjectComparisonItem(
                    subject_key=key,
                    subject_name_original=o.subject_name,
                    marks_original=o.marks_obtained,
                    max_marks_original=o.max_marks,
                    grade_original=o.grade,
                    status="MISMATCH",
                    reason="Subject present in original but missing from uploaded document.",
                )
            )
            continue
        if o is None and u is not None:
            items.append(
                SubjectComparisonItem(
                    subject_key=key,
                    subject_name_uploaded=u.subject_name,
                    marks_uploaded=u.marks_obtained,
                    max_marks_uploaded=u.max_marks,
                    grade_uploaded=u.grade,
                    status="MISMATCH",
                    reason="Extra subject present in uploaded document not found in original.",
                )
            )
            continue
        assert u is not None and o is not None
        issues: list[str] = []
        status: FieldMatchStatus = "MATCH"

        if normalize_text(u.subject_name) != normalize_text(o.subject_name):
            issues.append("subject name differs")
            status = "INCONCLUSIVE" if (_is_low_conf(u.confidence) or _is_low_conf(o.confidence)) else "MISMATCH"

        if u.marks_obtained is not None or o.marks_obtained is not None:
            if u.marks_obtained is None or o.marks_obtained is None:
                issues.append("marks missing in one document")
                if status == "MATCH":
                    status = "INCONCLUSIVE"
            elif not math.isclose(u.marks_obtained, o.marks_obtained, abs_tol=1e-6):
                issues.append(f"marks differ ({u.marks_obtained} vs {o.marks_obtained})")
                status = "MISMATCH"

        if u.max_marks is not None and o.max_marks is not None:
            if not math.isclose(u.max_marks, o.max_marks, abs_tol=1e-6):
                issues.append(f"max marks differ ({u.max_marks} vs {o.max_marks})")
                status = "MISMATCH"

        if u.grade and o.grade and normalize_text(u.grade) != normalize_text(o.grade):
            issues.append(f"grade differs ({u.grade} vs {o.grade})")
            status = "MISMATCH"

        items.append(
            SubjectComparisonItem(
                subject_key=key,
                subject_name_uploaded=u.subject_name,
                subject_name_original=o.subject_name,
                marks_uploaded=u.marks_obtained,
                marks_original=o.marks_obtained,
                max_marks_uploaded=u.max_marks,
                max_marks_original=o.max_marks,
                grade_uploaded=u.grade,
                grade_original=o.grade,
                status=status,
                reason="; ".join(issues) if issues else "Subject name and marks match.",
            )
        )

    return items


def compare_extractions(
    uploaded: AcademicExtraction,
    original: AcademicExtraction,
) -> tuple[dict[str, FieldComparisonResult], list[SubjectComparisonItem], dict[str, int]]:
    field_results: dict[str, FieldComparisonResult] = {}
    summary = {"MATCH": 0, "MISMATCH": 0, "INCONCLUSIVE": 0, "NOT_AVAILABLE": 0}

    for field_name in COMPARED_SCALAR_FIELDS:
        up_field = getattr(uploaded, field_name)
        or_field = getattr(original, field_name)
        result = _compare_scalar_field(field_name, up_field, or_field)
        field_results[field_name] = result
        summary[result.status] += 1

    subject_results = compare_subjects(uploaded.subjects, original.subjects)
    if subject_results:
        statuses = {item.status for item in subject_results}
        if "MISMATCH" in statuses:
            subj_status: FieldMatchStatus = "MISMATCH"
            subj_reason = "One or more subject records differ."
        elif "INCONCLUSIVE" in statuses:
            subj_status = "INCONCLUSIVE"
            subj_reason = "One or more subject records require manual review."
        else:
            subj_status = "MATCH"
            subj_reason = f"All {len(subject_results)} subject records match."
        field_results["subjects"] = FieldComparisonResult(
            uploaded=f"{len(uploaded.subjects)} subjects",
            original=f"{len(original.subjects)} subjects",
            status=subj_status,
            reason=subj_reason,
        )
        summary[subj_status] += 1
    else:
        field_results["subjects"] = FieldComparisonResult(
            uploaded=None,
            original=None,
            status="NOT_AVAILABLE",
            reason="No subject rows extracted from either document.",
        )
        summary["NOT_AVAILABLE"] += 1

    return field_results, subject_results, summary

