from __future__ import annotations

import logging
import os
import re
from html.parser import HTMLParser
from typing import Any

import numpy as np

from app.core.config import Settings
from app.modules.ocr.schemas import SubjectResult

logger = logging.getLogger(__name__)


class _HTMLTableParser(HTMLParser):
    """Lightweight HTML table parser for PPStructureV3 table outputs."""

    def __init__(self) -> None:
        super().__init__()
        self.rows: list[list[str]] = []
        self._in_cell = False
        self._current_row: list[str] = []
        self._current_cell: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "tr":
            self._current_row = []
        elif tag in {"td", "th"}:
            self._in_cell = True
            self._current_cell = []

    def handle_endtag(self, tag: str) -> None:
        if tag in {"td", "th"} and self._in_cell:
            self._in_cell = False
            text = re.sub(r"\s+", " ", "".join(self._current_cell)).strip()
            self._current_row.append(text)
        elif tag == "tr" and self._current_row:
            self.rows.append(self._current_row)
            self._current_row = []

    def handle_data(self, data: str) -> None:
        if self._in_cell:
            self._current_cell.append(data)


def parse_html_table_rows(html: str) -> list[list[str]]:
    parser = _HTMLTableParser()
    parser.feed(html)
    return parser.rows


def _parse_float(value: str | None) -> float | None:
    if not value:
        return None
    cleaned = value.replace(",", "").strip()
    match = re.search(r"(\d+(?:\.\d+)?)", cleaned)
    if not match:
        return None
    try:
        return float(match.group(1))
    except ValueError:
        return None


def _map_header_columns(headers: list[str]) -> dict[str, int]:
    """Identify marksheet column roles from header row text."""
    mapping: dict[str, int] = {}
    patterns: list[tuple[str, str]] = [
        ("subject_code", r"\b(code|sub\.?\s*code|course\s*code|paper\s*code)\b"),
        ("subject_name", r"\b(subject|course\s*title|course\s*name|paper|title)\b"),
        ("internal", r"\b(internal|ia|cia|ca|sessional|tw)\b"),
        ("external", r"\b(external|ese|theory|th|end\s*sem|written)\b"),
        ("practical", r"\b(practical|pr|lab|viva|oral)\b"),
        ("max_marks", r"\b(max|maximum|out\s*of|full\s*marks)\b"),
        ("obtained", r"\b(obtained|marks|total|scored|secure)\b"),
        ("credits", r"\b(credits?|cr\.?)\b"),
        ("grade", r"\b(grade|letter\s*grade|grd)\b"),
        ("result", r"\b(result|status|remark|pass/fail)\b"),
    ]
    for idx, raw in enumerate(headers):
        norm = raw.strip().lower()
        if not norm:
            continue
        for role, pattern in patterns:
            if role in mapping:
                continue
            if re.search(pattern, norm):
                mapping[role] = idx
                break
    return mapping


def extract_subjects_from_table_rows(
    rows: list[list[str]],
    page_number: int = 1,
    confidence: float = 0.85,
) -> list[SubjectResult]:
    """Convert structured HTML/matrix table rows into normalized SubjectResults."""
    if len(rows) < 2:
        return []

    header_idx = -1
    col_map: dict[str, int] = {}
    for idx in range(min(3, len(rows))):
        candidate_map = _map_header_columns(rows[idx])
        if "subject_name" in candidate_map and (
            "obtained" in candidate_map
            or "internal" in candidate_map
            or "external" in candidate_map
            or "grade" in candidate_map
        ):
            header_idx = idx
            col_map = candidate_map
            break

    if header_idx < 0:
        return []

    def _cell(row: list[str], role: str) -> str | None:
        idx = col_map.get(role)
        if idx is None or idx >= len(row):
            return None
        val = row[idx].strip()
        return val or None

    subjects: list[SubjectResult] = []
    for row in rows[header_idx + 1 :]:
        name = _cell(row, "subject_name")
        if not name:
            continue
        lower_name = name.lower()
        if any(skip in lower_name for skip in ("grand total", "total marks", "aggregate", "sgpa", "cgpa")):
            continue
        if lower_name in {"total", "result", "percentage"}:
            continue

        code = _cell(row, "subject_code")
        internal = _parse_float(_cell(row, "internal"))
        external = _parse_float(_cell(row, "external"))
        practical = _parse_float(_cell(row, "practical"))
        max_marks = _parse_float(_cell(row, "max_marks"))
        obtained_raw = _cell(row, "obtained")
        obtained: float | None = None
        if obtained_raw and "/" in obtained_raw:
            parts = obtained_raw.split("/", 1)
            obtained = _parse_float(parts[0])
            if max_marks is None:
                max_marks = _parse_float(parts[1])
        else:
            obtained = _parse_float(obtained_raw)

        # Fallback: compute obtained from component marks if total column was blank
        if obtained is None:
            comps = [v for v in (internal, external, practical) if v is not None]
            if comps:
                obtained = round(sum(comps), 2)

        credits = _parse_float(_cell(row, "credits"))
        grade = _cell(row, "grade")
        result_status = _cell(row, "result")

        subjects.append(
            SubjectResult(
                subject_code=code.upper() if code else None,
                subject_name=name,
                marks_obtained=obtained,
                max_marks=max_marks,
                internal_marks=internal,
                external_marks=external,
                practical_marks=practical,
                credits=credits,
                grade=grade.upper() if grade else None,
                result_status=result_status.upper() if result_status else None,
                confidence=round(confidence, 4),
                raw_text=" | ".join(c for c in row if c),
                page_number=page_number,
            )
        )
    return subjects


class PPStructureTableExtractor:
    """Optional PaddleOCR PPStructureV3 wrapper for table-aware marksheet extraction."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._pipeline: Any = None
        self._initialized = False
        self._error: str | None = None

    def initialize(self) -> None:
        if self._initialized or not self._settings.enable_ppstructure:
            return
        try:
            if self._settings.ocr_device == "cpu":
                os.environ.setdefault("FLAGS_use_mkldnn", "0")
                os.environ.setdefault("PADDLE_DISABLE_MKLDNN", "1")
            from paddleocr import PPStructureV3  # type: ignore[import-untyped]

            kwargs: dict[str, Any] = {
                "use_doc_orientation_classify": False,
                "use_doc_unwarping": False,
                "device": self._settings.ocr_device,
            }
            if self._settings.ocr_device == "cpu":
                kwargs["enable_mkldnn"] = False
            self._pipeline = PPStructureV3(**kwargs)
            self._initialized = True
            self._error = None
            logger.info("PPStructureV3 table extraction pipeline initialized.")
        except Exception as exc:  # pragma: no cover - runtime model dependent
            self._pipeline = None
            self._initialized = False
            self._error = f"{type(exc).__name__}: {exc}"
            logger.warning("PPStructureV3 unavailable: %s", self._error)

    @property
    def is_ready(self) -> bool:
        return self._initialized and self._pipeline is not None

    def extract_tables_from_bgr(
        self,
        image_bgr: np.ndarray,
        page_number: int = 1,
    ) -> tuple[list[SubjectResult], list[dict[str, Any]]]:
        """Return parsed SubjectResults and raw structured table summaries."""
        if not self.is_ready:
            return [], []

        subjects: list[SubjectResult] = []
        raw_tables: list[dict[str, Any]] = []
        try:
            outputs = self._pipeline.predict(image_bgr)
            for item in outputs:
                payload = item.json.get("res", item.json) if hasattr(item, "json") else (
                    item if isinstance(item, dict) else {}
                )
                for table in payload.get("table_res_list", []) or []:
                    html = table.get("pred_html") or ""
                    if not html:
                        continue
                    rows = parse_html_table_rows(html)
                    if not rows:
                        continue
                    raw_tables.append(
                        {"page_number": page_number, "row_count": len(rows), "rows": rows[:50]}
                    )
                    subjects.extend(
                        extract_subjects_from_table_rows(rows, page_number=page_number, confidence=0.88)
                    )
        except Exception as exc:
            logger.warning("PPStructureV3 inference failed on page %d: %s", page_number, type(exc).__name__)
        return subjects, raw_tables
