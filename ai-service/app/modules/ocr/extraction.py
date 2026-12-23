from __future__ import annotations

import re
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Callable

from app.modules.ocr.schemas import (
    AcademicExtraction,
    ExtractedField,
    PageResult,
    SubjectResult,
)


@dataclass
class _LineEntry:
    text: str
    confidence: float
    page_number: int


class FieldExtractor(ABC):
    """Extensible interface for academic field extraction (rule-based, ML, VLM)."""

    name: str = "base"

    @abstractmethod
    def extract(self, pages: list[PageResult]) -> tuple[AcademicExtraction, list[str]]:
        raise NotImplementedError


def _clean_value(value: str) -> str:
    cleaned = re.sub(r"\s+", " ", value).strip(" \t\r\n:;|,-–—")
    return cleaned.strip()


def _parse_float(value: str) -> float | None:
    match = re.search(r"(\d+(?:\.\d+)?)", value.replace(",", ""))
    if not match:
        return None
    try:
        return float(match.group(1))
    except ValueError:
        return None


def _parse_semester(value: str) -> int | str | None:
    cleaned = value.strip().upper()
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
    digit_match = re.search(r"\b(\d{1,2})(?:ST|ND|RD|TH)?\b", cleaned)
    if digit_match:
        num = int(digit_match.group(1))
        if 1 <= num <= 12:
            return num
    word_match = re.search(r"\b(X|IX|VIII|VII|VI|V|IV|III|II|I)\b", cleaned)
    if word_match and word_match.group(1) in roman_map:
        return roman_map[word_match.group(1)]
    return None


def _parse_int_or_float_marks(value: str) -> float | int | None:
    num = _parse_float(value)
    if num is None:
        return None
    return int(num) if num.is_integer() else round(num, 2)


def _flatten_lines(pages: list[PageResult]) -> list[_LineEntry]:
    entries: list[_LineEntry] = []
    for page in pages:
        if page.blocks:
            for block in page.blocks:
                for subline in block.text.splitlines():
                    stripped = subline.strip()
                    if stripped:
                        entries.append(
                            _LineEntry(
                                text=stripped,
                                confidence=block.confidence,
                                page_number=page.page_number,
                            )
                        )
        elif page.text.strip():
            conf = page.average_confidence if page.average_confidence is not None else 0.75
            for subline in page.text.splitlines():
                stripped = subline.strip()
                if stripped:
                    entries.append(
                        _LineEntry(
                            text=stripped,
                            confidence=conf,
                            page_number=page.page_number,
                        )
                    )
    return entries


_LABEL_PATTERNS: list[tuple[str, list[re.Pattern[str]], Callable[[str], object] | None]] = [
    (
        "certificate_id",
        [
            re.compile(
                r"\b(?:certificate\s*id|credential\s*id|cert\s*id)\s*[:\-–#]?\s*(CV-[A-Z0-9-]{4,})\b",
                re.IGNORECASE,
            ),
            re.compile(r"\b(CV-\d{4}-[A-Z0-9]{4,})\b", re.IGNORECASE),
        ],
        lambda v: v.upper(),
    ),
    (
        "certificate_number",
        [
            re.compile(
                r"^(?:certificate\s*(?:no|number|num)|cert\.?\s*no\.?|serial\s*(?:no|number)|sr\.?\s*no\.?|ref\.?\s*no\.?)\s*[:\-–#.]?\s*(.+)$",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
    (
        "prn",
        [
            re.compile(
                r"^(?:prn(?:\s*no\.?|\s*number)?|permanent\s*reg(?:istration)?\s*(?:no\.?|number)|registration\s*(?:no\.?|number)|reg\.?\s*no\.?|enrollment\s*(?:no\.?|number)|enrol\.?\s*no\.?|roll\s*(?:no\.?|number)|seat\s*(?:no\.?|number)|usn|student\s*id)\s*[:\-–#.]?\s*([A-Z0-9][A-Z0-9/\-]{2,})$",
                re.IGNORECASE,
            ),
            re.compile(
                r"\b(?:prn|reg(?:istration)?\.?\s*no\.?|roll\s*no\.?|enrollment\s*no\.?|seat\s*no\.?)\s*[:\-–#]?\s*([A-Z0-9][A-Z0-9/\-]{3,})\b",
                re.IGNORECASE,
            ),
        ],
        lambda v: v.upper(),
    ),
    (
        "student_name",
        [
            re.compile(
                r"^(?:name\s*of\s*(?:the\s*)?(?:student|candidate|learner)|student(?:'s)?\s*name|candidate(?:'s)?\s*name|holder\s*name|recipient\s*name|awarded\s*to|conferred\s*(?:on|upon))\s*[:\-–]?\s*(.+)$",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
    (
        "institution_name",
        [
            re.compile(
                r"^(?:name\s*of\s*(?:the\s*)?(?:college|institution|institute|school)|college\s*name|institution(?:\s*name)?|institute(?:\s*name)?|school)\s*[:\-–]?\s*(.+)$",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
    (
        "university_name",
        [
            re.compile(
                r"^(?:university(?:\s*name)?|affiliated\s*to|awarding\s*university)\s*[:\-–]?\s*(.+)$",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
    (
        "course",
        [
            re.compile(
                r"^(?:course(?:\s*/\s*degree)?|degree(?:\s*/\s*course)?|programme|program|qualification|examination\s*course)\s*[:\-–]?\s*(.+)$",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
    (
        "department",
        [
            re.compile(
                r"^(?:department(?:\s*/\s*branch)?|branch(?:\s*/\s*specialization)?|specialization|discipline|faculty|stream)\s*[:\-–]?\s*(.+)$",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
    (
        "semester",
        [
            re.compile(
                r"\b(?:semester|sem\.?|term)\s*[:\-–#]?\s*([IVX]{1,4}|\d{1,2}(?:st|nd|rd|th)?)\b",
                re.IGNORECASE,
            ),
        ],
        _parse_semester,
    ),
    (
        "examination_name",
        [
            re.compile(
                r"^(?:examination(?:\s*name)?|exam(?:\s*name)?|name\s*of\s*examination|assessment)\s*[:\-–]?\s*(.+)$",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
    (
        "academic_year",
        [
            re.compile(
                r"\b(?:academic\s*year|session|batch|year\s*of\s*passing)\s*[:\-–]?\s*(\d{4}\s*[-/–]\s*\d{2,4}|\d{4})\b",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
    (
        "issue_date",
        [
            re.compile(
                r"\b(?:date\s*of\s*issue|issue\s*date|issued\s*on|date\s*issued|result\s*date|date)\s*[:\-–]?\s*(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|\d{1,2}\s+[A-Za-z]{3,9}\s*,?\s*\d{4}|[A-Za-z]{3,9}\s+\d{1,2}\s*,?\s*\d{4})\b",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
    (
        "certificate_type",
        [
            re.compile(
                r"^(?:certificate\s*type|document\s*type|type)\s*[:\-–]?\s*(degree|diploma|bonafide|marksheet|transcript|course|internship|training|achievement)\b",
                re.IGNORECASE,
            ),
        ],
        lambda v: v.lower(),
    ),
    (
        "percentage",
        [
            re.compile(
                r"\b(?:percentage|percent|aggregate\s*percentage|marks\s*%)\s*[:\-–]?\s*(\d{1,3}(?:\.\d{1,2})?)\s*%?",
                re.IGNORECASE,
            ),
        ],
        lambda v: _parse_float(v) if (_parse_float(v) is not None and _parse_float(v) <= 100) else None,  # type: ignore[operator]
    ),
    (
        "sgpa",
        [
            re.compile(
                r"\b(?:sgpa|semester\s*grade\s*point\s*average|spi|gpa)\s*[:\-–]?\s*(\d{1,2}(?:\.\d{1,3})?)\b",
                re.IGNORECASE,
            ),
        ],
        lambda v: _parse_float(v) if (_parse_float(v) is not None and _parse_float(v) <= 10.0) else None,  # type: ignore[operator]
    ),
    (
        "cgpa",
        [
            re.compile(
                r"\b(?:cgpa|cumulative\s*grade\s*point\s*average|cpi|ogpa)\s*[:\-–]?\s*(\d{1,2}(?:\.\d{1,3})?)\b",
                re.IGNORECASE,
            ),
        ],
        lambda v: _parse_float(v) if (_parse_float(v) is not None and _parse_float(v) <= 10.0) else None,  # type: ignore[operator]
    ),
    (
        "result_status",
        [
            re.compile(
                r"^(?:result(?:\s*status)?|overall\s*result|final\s*result|class|division|grade)\s*[:\-–]?\s*(.+)$",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
    (
        "authorized_signatory",
        [
            re.compile(
                r"^(?:authorized\s*signatory|controller\s*of\s*examinations|registrar|principal|dean|signed\s*by|issued\s*by)\s*[:\-–]?\s*(.+)$",
                re.IGNORECASE,
            ),
        ],
        None,
    ),
]

_TOTAL_MARKS_PATTERNS = [
    re.compile(
        r"\b(?:grand\s*total|total\s*marks|marks\s*obtained|aggregate\s*marks)\s*[:\-–]?\s*(\d+(?:\.\d+)?)\s*(?:/|out\s*of)\s*(\d+(?:\.\d+)?)\b",
        re.IGNORECASE,
    ),
    re.compile(
        r"\b(?:grand\s*total|total\s*marks|marks\s*obtained)\s*[:\-–]?\s*(\d+(?:\.\d+)?)\b",
        re.IGNORECASE,
    ),
]

_NARRATIVE_PATTERNS = [
    (
        "student_name",
        re.compile(
            r"certify\s+that\s+(?:mr\.?|ms\.?|mrs\.?|miss|dr\.?)?\s*([A-Z][A-Za-z .'-]{2,80}?)\s+(?:has\s+successfully|bearing|son\s+of|daughter\s+of|s/o|d/o|with\s+prn|roll\s+no|reg\.?\s*no|has\s+completed|is\s+awarded)",
            re.IGNORECASE,
        ),
    ),
    (
        "course",
        re.compile(
            r"(?:completed|awarded|conferred)\s+(?:the\s+)?(?:degree\s+of|diploma\s+in|course\s+in|program(?:me)?\s+in)?\s*([A-Z][A-Za-z0-9 .&()/'-]{3,90}?)(?:\s+with\b|\s+in\s+the\s+year|\s+on\s+\d|[.,;\n])",
            re.IGNORECASE,
        ),
    ),
]

_SUBJECT_HEADER_RE = re.compile(
    r"\b(?:subject|course\s*code|paper|title\s*of\s*course)\b",
    re.IGNORECASE,
)

# Typical tabular subject line patterns:
# e.g. "CS601  Operating Systems  85  100  A+"
# e.g. "Operating Systems | 85/100 | Pass"
# e.g. "Data Structures   78   100"
_SUBJECT_ROW_WITH_CODE_RE = re.compile(
    r"^([A-Z]{2,6}[- ]?\d{2,4}[A-Z]?)\s+([A-Za-z][A-Za-z0-9 &()/'.,\-]{2,60}?)\s+(\d{1,3}(?:\.\d+)?)\s*(?:/\s*(\d{1,3}(?:\.\d+)?)|\s+(\d{1,3}(?:\.\d+)?))(?:\s+([A-F][+-]?|O|S|P|PASS|FAIL|ATKT|ABSENT|AB))?\s*$",
    re.IGNORECASE,
)
_SUBJECT_ROW_SIMPLE_RE = re.compile(
    r"^([A-Za-z][A-Za-z0-9 &()/'\-]{2,60}?)\s+(\d{1,3}(?:\.\d+)?)\s*/\s*(\d{1,3}(?:\.\d+)?)(?:\s+([A-F][+-]?|O|S|P|PASS|FAIL|ATKT|ABSENT|AB))?\s*$",
    re.IGNORECASE,
)
_SUBJECT_ROW_PIPE_RE = re.compile(
    r"^([A-Za-z0-9 \-]{3,14})?\s*\|\s*([A-Za-z][A-Za-z0-9 &()/'\-]{2,60})\s*\|\s*(\d{1,3}(?:\.\d+)?)\s*(?:/\s*|\|\s*)(\d{1,3}(?:\.\d+)?)(?:\s*\|\s*([A-Za-z+-]+))?\s*$"
)
_SUBJECT_ROW_COLUMNS_RE = re.compile(
    r"^([A-Za-z][A-Za-z &()/'\-]{3,55}?)\s{2,}(\d{1,3}(?:\.\d+)?)\s{1,}(\d{1,3}(?:\.\d+)?)(?:\s{1,}([A-F][+-]?|O|S|P|PASS|FAIL|ATKT|AB))?\s*$",
    re.IGNORECASE,
)

_NON_SUBJECT_WORDS = {
    "total",
    "grand total",
    "aggregate",
    "percentage",
    "sgpa",
    "cgpa",
    "result",
    "semester",
    "date",
    "page",
    "maximum",
    "obtained",
    "marks",
    "subject",
    "subjects",
}

_STOP_LABEL_HEADERS = {
    "student name",
    "name of student",
    "candidate name",
    "prn",
    "prn no",
    "registration no",
    "roll no",
    "institution",
    "college",
    "university",
    "course",
    "degree",
    "department",
    "branch",
    "semester",
    "academic year",
    "issue date",
    "date of issue",
    "certificate number",
    "certificate no",
    "certificate id",
    "total marks",
    "percentage",
    "sgpa",
    "cgpa",
    "result",
    "result status",
    "authorized signatory",
}

_INLINE_NOISE_RE = re.compile(
    r"^(?:this\s+is\s+to\s+certify|government\s+of|statement\s+of\s+marks|marksheet|provisional|transcript|degree\s+certificate|certificate\s+of)",
    re.IGNORECASE,
)

_SIGNATORY_TITLE_RE = re.compile(
    r"\b(?:controller\s+of\s+examinations|registrar|principal|dean|authorized\s+signatory)\b",
    re.IGNORECASE,
)


def _is_meaningful_value(val: str) -> bool:
    if not val:
        return False
    lowered = val.strip().lower().rstrip(":")
    if lowered in _STOP_LABEL_HEADERS:
        return False
    return any(ch.isalnum() for ch in val)


def _extract_subjects(lines: list[_LineEntry]) -> list[SubjectResult]:
    subjects: list[SubjectResult] = []
    seen_keys: set[str] = set()

    for entry in lines:
        text = entry.text.strip()
        if not text or len(text) < 5:
            continue
        # Normalize pipe / tab spacing for easier matching
        candidate_text = re.sub(r"\t+", "  ", text)

        match = _SUBJECT_ROW_PIPE_RE.match(candidate_text)
        if match:
            code, name, marks_str, max_str, grade_or_status = match.groups()
            clean_name = _clean_value(name)
            if clean_name.lower() in _NON_SUBJECT_WORDS:
                continue
            key = f"{(code or '').upper()}|{clean_name.lower()}"
            if key in seen_keys:
                continue
            seen_keys.add(key)
            marks = _parse_float(marks_str)
            max_m = _parse_float(max_str)
            if max_m is not None and marks is not None and marks > max_m:
                continue
            grade, status = _split_grade_status(grade_or_status)
            subjects.append(
                SubjectResult(
                    subject_code=_clean_value(code).upper() if code else None,
                    subject_name=clean_name,
                    marks_obtained=marks,
                    max_marks=max_m,
                    grade=grade,
                    result_status=status,
                    confidence=round(entry.confidence, 4),
                    raw_text=text,
                    page_number=entry.page_number,
                )
            )
            continue

        match = _SUBJECT_ROW_WITH_CODE_RE.match(candidate_text)
        if match:
            code, name, marks_str, slash_max, space_max, grade_or_status = match.groups()
            clean_name = _clean_value(name)
            if clean_name.lower() in _NON_SUBJECT_WORDS:
                continue
            key = f"{code.upper()}|{clean_name.lower()}"
            if key in seen_keys:
                continue
            seen_keys.add(key)
            marks = _parse_float(marks_str)
            max_m = _parse_float(slash_max or space_max)
            if max_m is not None and marks is not None and marks > max_m:
                continue
            grade, status = _split_grade_status(grade_or_status)
            subjects.append(
                SubjectResult(
                    subject_code=_clean_value(code).upper(),
                    subject_name=clean_name,
                    marks_obtained=marks,
                    max_marks=max_m,
                    grade=grade,
                    result_status=status,
                    confidence=round(entry.confidence, 4),
                    raw_text=text,
                    page_number=entry.page_number,
                )
            )
            continue

        match = _SUBJECT_ROW_SIMPLE_RE.match(candidate_text)
        if match:
            name, marks_str, max_str, grade_or_status = match.groups()
            clean_name = _clean_value(name)
            if (
                clean_name.lower() in _NON_SUBJECT_WORDS
                or any(k in clean_name.lower() for k in ("total", "marks", "date", "sgpa", "cgpa"))
            ):
                continue
            key = f"|{clean_name.lower()}"
            if key in seen_keys:
                continue
            seen_keys.add(key)
            marks = _parse_float(marks_str)
            max_m = _parse_float(max_str)
            if max_m is not None and marks is not None and marks > max_m:
                continue
            grade, status = _split_grade_status(grade_or_status)
            subjects.append(
                SubjectResult(
                    subject_name=clean_name,
                    marks_obtained=marks,
                    max_marks=max_m,
                    grade=grade,
                    result_status=status,
                    confidence=round(entry.confidence, 4),
                    raw_text=text,
                    page_number=entry.page_number,
                )
            )
            continue

        match = _SUBJECT_ROW_COLUMNS_RE.match(candidate_text)
        if match:
            name, marks_str, max_str, grade_or_status = match.groups()
            clean_name = _clean_value(name)
            if (
                clean_name.lower() in _NON_SUBJECT_WORDS
                or any(k in clean_name.lower() for k in ("total", "percentage", "sgpa", "cgpa", "date", "semester"))
            ):
                continue
            key = f"|{clean_name.lower()}"
            if key in seen_keys:
                continue
            marks = _parse_float(marks_str)
            max_m = _parse_float(max_str)
            if max_m is None or marks is None or max_m <= 0 or marks > max_m or max_m > 500:
                continue
            seen_keys.add(key)
            grade, status = _split_grade_status(grade_or_status)
            subjects.append(
                SubjectResult(
                    subject_name=clean_name,
                    marks_obtained=marks,
                    max_marks=max_m,
                    grade=grade,
                    result_status=status,
                    confidence=round(entry.confidence, 4),
                    raw_text=text,
                    page_number=entry.page_number,
                )
            )

    return subjects


def _split_grade_status(token: str | None) -> tuple[str | None, str | None]:
    if not token:
        return None, None
    cleaned = token.strip().upper()
    if cleaned in {"PASS", "FAIL", "ATKT", "ABSENT", "AB", "PASSED", "FAILED"}:
        return None, cleaned
    return cleaned, None


class RuleBasedAcademicExtractor(FieldExtractor):
    """Rule-based extractor supporting diverse academic certificate and marksheet layouts."""

    name = "rule_based_v1"

    def extract(self, pages: list[PageResult]) -> tuple[AcademicExtraction, list[str]]:
        lines = _flatten_lines(pages)
        warnings: list[str] = []
        fields: dict[str, ExtractedField] = {}

        def _set_if_empty(name: str, field: ExtractedField) -> None:
            if name not in fields and field.value is not None:
                fields[name] = field

        # 1. Explicit label-based matching (single-line and label-followed-by-next-line)
        for idx, entry in enumerate(lines):
            text = entry.text
            for field_name, patterns, transform in _LABEL_PATTERNS:
                if field_name in fields:
                    continue
                for pattern in patterns:
                    match = pattern.search(text)
                    if not match:
                        continue
                    raw_val = _clean_value(match.group(1))
                    if not _is_meaningful_value(raw_val):
                        continue
                    value: object = transform(raw_val) if transform else raw_val
                    if value is None:
                        continue
                    _set_if_empty(
                        field_name,
                        ExtractedField(
                            value=value,
                            confidence=round(entry.confidence, 4),
                            raw_text=text,
                            page_number=entry.page_number,
                        ),
                    )
                    break

            # Total marks (with optional denominator)
            if "total_marks" not in fields:
                for pattern in _TOTAL_MARKS_PATTERNS:
                    match = pattern.search(text)
                    if not match:
                        continue
                    obtained = _parse_int_or_float_marks(match.group(1))
                    if obtained is None:
                        continue
                    _set_if_empty(
                        "total_marks",
                        ExtractedField(
                            value=obtained,
                            confidence=round(entry.confidence, 4),
                            raw_text=text,
                            page_number=entry.page_number,
                        ),
                    )
                    if match.lastindex and match.lastindex >= 2 and match.group(2):
                        max_total = _parse_int_or_float_marks(match.group(2))
                        if max_total is not None:
                            _set_if_empty(
                                "max_total_marks",
                                ExtractedField(
                                    value=max_total,
                                    confidence=round(entry.confidence, 4),
                                    raw_text=text,
                                    page_number=entry.page_number,
                                ),
                            )
                    break

            # Label-only line followed by value on next line
            lowered_label = text.strip().lower().rstrip(":- ")
            if idx + 1 < len(lines):
                next_entry = lines[idx + 1]
                next_val = _clean_value(next_entry.text)
                if _is_meaningful_value(next_val):
                    mapping = {
                        "student name": "student_name",
                        "name of student": "student_name",
                        "candidate name": "student_name",
                        "prn": "prn",
                        "prn no": "prn",
                        "registration no": "prn",
                        "roll no": "prn",
                        "institution": "institution_name",
                        "college": "institution_name",
                        "university": "university_name",
                        "course": "course",
                        "degree": "course",
                        "department": "department",
                        "branch": "department",
                        "certificate no": "certificate_number",
                        "certificate number": "certificate_number",
                        "certificate id": "certificate_id",
                        "examination": "examination_name",
                        "result": "result_status",
                        "result status": "result_status",
                        "authorized signatory": "authorized_signatory",
                    }
                    target = mapping.get(lowered_label)
                    if target and target not in fields:
                        value = next_val.upper() if target in {"prn", "certificate_id"} else next_val
                        _set_if_empty(
                            target,
                            ExtractedField(
                                value=value,
                                confidence=round(min(entry.confidence, next_entry.confidence), 4),
                                raw_text=f"{text} {next_entry.text}",
                                page_number=next_entry.page_number,
                            ),
                        )

        # 2. Narrative / prose certificate patterns
        full_text = "\n".join(entry.text for entry in lines)
        avg_conf = (
            round(sum(e.confidence for e in lines) / len(lines), 4)
            if lines
            else None
        )
        for field_name, pattern in _NARRATIVE_PATTERNS:
            if field_name in fields:
                continue
            match = pattern.search(full_text)
            if match:
                val = _clean_value(match.group(1))
                if _is_meaningful_value(val):
                    _set_if_empty(
                        field_name,
                        ExtractedField(
                            value=val,
                            confidence=avg_conf,
                            raw_text=match.group(0).strip(),
                            page_number=1,
                        ),
                    )

        # 3. Header heuristics for university / institution name & signatory name
        for entry in lines[:8]:
            text = entry.text
            if _INLINE_NOISE_RE.search(text):
                continue
            if "university_name" not in fields and re.search(r"\buniversity\b", text, re.IGNORECASE):
                _set_if_empty(
                    "university_name",
                    ExtractedField(
                        value=_clean_value(text),
                        confidence=round(entry.confidence, 4),
                        raw_text=text,
                        page_number=entry.page_number,
                    ),
                )
            elif "institution_name" not in fields and re.search(
                r"\b(?:college|institute|institution|academy|school\s+of)\b",
                text,
                re.IGNORECASE,
            ):
                _set_if_empty(
                    "institution_name",
                    ExtractedField(
                        value=_clean_value(text),
                        confidence=round(entry.confidence, 4),
                        raw_text=text,
                        page_number=entry.page_number,
                    ),
                )

        # Detect signatory printed above a title like "Controller of Examinations"
        if "authorized_signatory" not in fields:
            for idx, entry in enumerate(lines):
                if _SIGNATORY_TITLE_RE.search(entry.text) and idx > 0:
                    prev = lines[idx - 1]
                    if (
                        re.match(r"^(?:dr\.?|prof\.?|mr\.?|ms\.?|mrs\.?)?\s*[A-Z][A-Za-z .'-]{2,50}$", prev.text)
                        and ":" not in prev.text
                        and not _SUBJECT_HEADER_RE.search(prev.text)
                    ):
                        _set_if_empty(
                            "authorized_signatory",
                            ExtractedField(
                                value=_clean_value(prev.text),
                                confidence=round(min(prev.confidence, entry.confidence), 4),
                                raw_text=f"{prev.text} | {entry.text}",
                                page_number=prev.page_number,
                            ),
                        )
                        break

        # 4. Subject table extraction
        subjects = _extract_subjects(lines)

        # 5. Document type fallback from headings if not explicitly labeled
        if "certificate_type" not in fields:
            heading_sample = " ".join(e.text for e in lines[:10]).lower()
            for keyword, ctype in [
                ("statement of marks", "marksheet"),
                ("marksheet", "marksheet"),
                ("mark sheet", "marksheet"),
                ("transcript", "transcript"),
                ("degree certificate", "degree"),
                ("provisional degree", "degree"),
                ("diploma", "diploma"),
                ("bonafide", "bonafide"),
                ("internship", "internship"),
            ]:
                if keyword in heading_sample:
                    _set_if_empty(
                        "certificate_type",
                        ExtractedField(
                            value=ctype,
                            confidence=avg_conf,
                            raw_text=keyword,
                            page_number=1,
                        ),
                    )
                    break

        if not lines:
            warnings.append("No text lines available for academic field extraction.")
        elif "student_name" not in fields and "prn" not in fields and "certificate_id" not in fields:
            warnings.append(
                "Could not extract primary identifiers (student name, PRN, or certificate ID)."
            )

        extraction = AcademicExtraction(
            student_name=fields.get("student_name", ExtractedField()),
            prn=fields.get("prn", ExtractedField()),
            institution_name=fields.get("institution_name", ExtractedField()),
            university_name=fields.get("university_name", ExtractedField()),
            course=fields.get("course", ExtractedField()),
            department=fields.get("department", ExtractedField()),
            semester=fields.get("semester", ExtractedField()),
            examination_name=fields.get("examination_name", ExtractedField()),
            academic_year=fields.get("academic_year", ExtractedField()),
            issue_date=fields.get("issue_date", ExtractedField()),
            certificate_number=fields.get("certificate_number", ExtractedField()),
            certificate_id=fields.get("certificate_id", ExtractedField()),
            certificate_type=fields.get("certificate_type", ExtractedField()),
            subjects=subjects,
            total_marks=fields.get("total_marks", ExtractedField()),
            max_total_marks=fields.get("max_total_marks", ExtractedField()),
            percentage=fields.get("percentage", ExtractedField()),
            sgpa=fields.get("sgpa", ExtractedField()),
            cgpa=fields.get("cgpa", ExtractedField()),
            result_status=fields.get("result_status", ExtractedField()),
            authorized_signatory=fields.get("authorized_signatory", ExtractedField()),
        )
        return extraction, warnings

