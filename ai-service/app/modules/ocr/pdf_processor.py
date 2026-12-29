from __future__ import annotations

import logging
from pathlib import Path

import cv2
import pymupdf as fitz  # PyMuPDF
import numpy as np

from app.core.config import Settings
from app.modules.ocr.engine import (
    OCREngineError,
    PaddleOCREngine,
    sort_text_blocks_reading_order,
)
from app.modules.ocr.image_processor import (
    compute_average_confidence,
    preprocess_bgr_for_ocr,
)
from app.modules.ocr.schemas import PageResult, TextBlock
from app.utils.file_validation import FileValidationError

logger = logging.getLogger(__name__)


def _is_text_layer_sufficient(text: str, settings: Settings) -> bool:
    """Determine if a PDF page's embedded text layer is usable without OCR."""
    stripped = text.strip()
    if len(stripped) < settings.min_text_layer_chars:
        return False

    words = [w for w in stripped.split() if any(ch.isalnum() for ch in w)]
    if len(words) < settings.min_text_layer_words:
        return False

    alnum = sum(1 for ch in stripped if ch.isalnum())
    ratio = alnum / max(1, len(stripped))
    if ratio < settings.min_text_layer_alnum_ratio:
        return False

    # Reject obvious mojibake / replacement character dumps
    replacement_ratio = stripped.count("\ufffd") / max(1, len(stripped))
    if replacement_ratio > 0.05:
        return False

    return True


def _extract_text_layer_blocks(page: fitz.Page) -> list[TextBlock]:
    """Extract line-level text blocks and bounding boxes from a digital PDF page."""
    blocks: list[TextBlock] = []
    page_dict = page.get_text("dict")
    for raw_block in page_dict.get("blocks", []):
        if raw_block.get("type") != 0:  # 0 == text block
            continue
        for line in raw_block.get("lines", []):
            spans = line.get("spans", [])
            text = "".join(span.get("text", "") for span in spans).strip()
            if not text:
                continue
            bbox = line.get("bbox")
            if bbox and len(bbox) == 4:
                x1, y1, x2, y2 = (round(float(v), 2) for v in bbox)
                poly = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
            else:
                poly = []

            # Preserve the dominant span style. A line can contain multiple
            # styles, but this gives the template designer useful defaults
            # without changing the existing line-level OCR contract.
            styled_spans = [span for span in spans if str(span.get("text", "")).strip()]
            dominant_span = max(styled_spans, key=lambda span: len(str(span.get("text", "")))) if styled_spans else {}
            font_name = str(dominant_span.get("font", "")).strip() or None
            raw_size = dominant_span.get("size")
            font_size = float(raw_size) if isinstance(raw_size, (int, float)) and float(raw_size) > 0 else None
            raw_flags = dominant_span.get("flags", 0)
            flags = int(raw_flags) if isinstance(raw_flags, (int, float)) else 0
            font_weight = "bold" if flags & 16 else "normal"
            font_style = "italic" if flags & 2 else "normal"
            raw_color = dominant_span.get("color")
            font_color = None
            if isinstance(raw_color, (int, float)):
                color = int(raw_color) & 0xFFFFFF
                font_color = f"#{color:06X}"
            blocks.append(
                TextBlock(
                    text=text,
                    bbox=poly,
                    # Embedded PDF text layers are deterministic; not an OCR probability.
                    confidence=0.99,
                    source="text_layer",
                    font_name=font_name,
                    font_size=font_size,
                    font_weight=font_weight,
                    font_style=font_style,
                    font_color=font_color,
                )
            )
    return sort_text_blocks_reading_order(blocks)


def render_pdf_page_to_bgr(
    page: fitz.Page,
    dpi: int,
    max_dimension: int,
) -> np.ndarray:
    """Render a PyMuPDF page to an OpenCV BGR array with safe dimension caps."""
    rect = page.rect
    base_scale = dpi / 72.0
    max_side_pt = max(1.0, rect.width, rect.height)
    scale = min(base_scale, max_dimension / max_side_pt)
    scale = max(0.5, scale)

    matrix = fitz.Matrix(scale, scale)
    pixmap = page.get_pixmap(matrix=matrix, colorspace=fitz.csRGB, alpha=False)
    arr = np.frombuffer(pixmap.samples, dtype=np.uint8).reshape(
        pixmap.height, pixmap.width, pixmap.n
    )
    return cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)


def open_pdf_safely(pdf_source: bytes | Path, settings: Settings) -> fitz.Document:
    """Open a PDF from bytes or path and validate it is not malformed or encrypted."""
    try:
        if isinstance(pdf_source, Path):
            doc = fitz.open(str(pdf_source))
        else:
            doc = fitz.open(stream=pdf_source, filetype="pdf")
    except Exception as exc:
        raise FileValidationError(
            "Uploaded PDF is malformed or cannot be parsed.",
            status_code=400,
        ) from exc

    if doc.is_encrypted:
        doc.close()
        raise FileValidationError(
            "Password-protected or encrypted PDFs are not supported.",
            status_code=400,
        )

    if doc.page_count < 1:
        doc.close()
        raise FileValidationError(
            "Uploaded PDF contains no pages.",
            status_code=400,
        )

    if doc.page_count > settings.max_pdf_pages:
        count = doc.page_count
        doc.close()
        raise FileValidationError(
            f"PDF has {count} pages, exceeding the maximum allowed limit of {settings.max_pdf_pages}.",
            status_code=400,
        )

    return doc


def process_pdf_file(
    pdf_path: Path,
    ocr_engine: PaddleOCREngine,
    settings: Settings,
) -> tuple[list[PageResult], list[str]]:
    """Process a PDF file using text layer where usable, otherwise PaddleOCR."""
    doc = open_pdf_safely(pdf_path, settings)
    pages: list[PageResult] = []
    warnings: list[str] = []

    try:
        for page_index in range(doc.page_count):
            page = doc[page_index]
            page_number = page_index + 1
            page_warnings: list[str] = []

            raw_text = page.get_text("text") or ""
            if _is_text_layer_sufficient(raw_text, settings):
                blocks = _extract_text_layer_blocks(page)
                pages.append(
                    PageResult(
                        page_number=page_number,
                        width=round(float(page.rect.width), 2),
                        height=round(float(page.rect.height), 2),
                        extraction_method="text_layer",
                        text="\n".join(b.text for b in blocks),
                        average_confidence=compute_average_confidence(blocks),
                        rotation_corrected_degrees=0,
                        blocks=blocks,
                        warnings=page_warnings,
                    )
                )
                continue

            # Insufficient text layer -> render and run PaddleOCR
            if not ocr_engine.is_ready:
                page_warnings.append(
                    f"Page {page_number} has insufficient text layer and OCR engine is unavailable."
                )
                if raw_text.strip():
                    blocks = _extract_text_layer_blocks(page)
                    pages.append(
                        PageResult(
                            page_number=page_number,
                            width=round(float(page.rect.width), 2),
                            height=round(float(page.rect.height), 2),
                            extraction_method="text_layer",
                            text="\n".join(b.text for b in blocks),
                            average_confidence=compute_average_confidence(blocks),
                            blocks=blocks,
                            warnings=page_warnings,
                        )
                    )
                    warnings.extend(page_warnings)
                    continue
                raise OCREngineError(
                    f"Page {page_number} requires OCR, but the OCR engine is unavailable."
                )

            rendered_bgr = render_pdf_page_to_bgr(
                page,
                dpi=settings.pdf_render_dpi,
                max_dimension=settings.max_render_dimension,
            )
            ocr_bgr, rotation_deg, prep_warnings = preprocess_bgr_for_ocr(
                rendered_bgr,
                max_dimension=settings.max_render_dimension,
                apply_deskew=True,
            )
            page_warnings.extend(prep_warnings)

            ocr_blocks = ocr_engine.recognize(ocr_bgr)
            if not ocr_blocks and raw_text.strip():
                # Keep sparse embedded text rather than returning empty
                fallback_blocks = _extract_text_layer_blocks(page)
                method = "hybrid"
                final_blocks = fallback_blocks
                page_warnings.append(
                    f"Page {page_number} OCR returned no text; fell back to sparse embedded text layer."
                )
            else:
                method = "ocr"
                final_blocks = ocr_blocks

            if not final_blocks:
                page_warnings.append(f"No readable text detected on page {page_number}.")

            pages.append(
                PageResult(
                    page_number=page_number,
                    width=round(float(ocr_bgr.shape[1]), 2),
                    height=round(float(ocr_bgr.shape[0]), 2),
                    extraction_method=method,
                    text="\n".join(b.text for b in final_blocks),
                    average_confidence=compute_average_confidence(final_blocks),
                    rotation_corrected_degrees=rotation_deg,
                    blocks=final_blocks,
                    warnings=page_warnings,
                )
            )
            warnings.extend(page_warnings)
    finally:
        doc.close()

    return pages, warnings

