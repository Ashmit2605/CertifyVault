from __future__ import annotations

import logging
import tempfile
import time
from pathlib import Path

from app.core.config import Settings
from app.modules.ocr.engine import OCREngineError, PaddleOCREngine
from app.modules.ocr.extraction import FieldExtractor, RuleBasedAcademicExtractor
from app.modules.ocr.image_processor import (
    compute_average_confidence,
    process_image_bytes,
)
from app.modules.ocr.pdf_forensics import (
    analyze_image_forensics,
    analyze_pdf_forensics,
)
from app.modules.ocr.pdf_processor import process_pdf_file
from app.modules.ocr.qr_detector import (
    detect_qr_codes_in_image_bytes,
    detect_qr_codes_in_pdf,
)
from app.modules.ocr.schemas import (
    DetectedQRCode,
    DocumentForensics,
    DocumentMetadata,
    OCRAnalysisResponse,
    PageResult,
    SubjectResult,
)
from app.modules.ocr.signature_stamp_detector import (
    analyze_pdf_signatures_and_stamps,
    analyze_signatures_and_stamps,
)
from app.modules.ocr.table_extractor import PPStructureTableExtractor
from app.modules.ocr.vlm_fallback import ConditionalVLMFallback
from app.utils.file_validation import ValidatedDocument

logger = logging.getLogger(__name__)


class OCRService:
    """Orchestrates document validation, OCR/text extraction, table parsing, QR, signature/stamp, and forensics."""

    def __init__(
        self,
        ocr_engine: PaddleOCREngine,
        settings: Settings,
        extractor: FieldExtractor | None = None,
        table_extractor: PPStructureTableExtractor | None = None,
        vlm_fallback: ConditionalVLMFallback | None = None,
    ) -> None:
        self._ocr_engine = ocr_engine
        self._settings = settings
        self._extractor = extractor or RuleBasedAcademicExtractor()
        self._table_extractor = table_extractor or PPStructureTableExtractor(settings)
        self._vlm_fallback = vlm_fallback or ConditionalVLMFallback(settings)

    def analyze_document(
        self,
        document: ValidatedDocument,
        lang_hint: str | None = None,
        skip_forensics: bool = False,
        reference_signature_bytes: bytes | None = None,
        reference_stamp_bytes: bytes | None = None,
    ) -> OCRAnalysisResponse:
        started = time.perf_counter()
        warnings: list[str] = []
        pages: list[PageResult]
        qr_codes: list[DetectedQRCode] = []
        forensics: DocumentForensics | None = None
        structured_tables: list[dict] = []
        table_subjects: list[SubjectResult] = []

        if lang_hint and lang_hint.lower() != self._settings.ocr_lang.lower():
            if lang_hint.lower() not in self._settings.ocr_allowed_langs:
                warnings.append(
                    f"Requested OCR language hint '{lang_hint}' is not enabled; using default '{self._settings.ocr_lang}'."
                )
            else:
                warnings.append(
                    f"OCR language hint '{lang_hint}' received (active engine model: '{self._settings.ocr_lang}')."
                )

        if document.format == "pdf":
            tmp_path: Path | None = None
            try:
                with tempfile.NamedTemporaryFile(
                    suffix=".pdf", prefix="cv_ocr_", delete=False
                ) as tmp:
                    tmp.write(document.content)
                    tmp_path = Path(tmp.name)
                pages, pdf_warnings = process_pdf_file(
                    tmp_path, self._ocr_engine, self._settings
                )
                warnings.extend(pdf_warnings)
                if not skip_forensics:
                    qr_codes = detect_qr_codes_in_pdf(tmp_path, self._settings)
                    forensics = analyze_pdf_forensics(
                        document.content, tmp_path, self._settings
                    )
                    sig_stamp = analyze_pdf_signatures_and_stamps(
                        tmp_path,
                        self._settings,
                        reference_signature_bytes=reference_signature_bytes,
                        reference_stamp_bytes=reference_stamp_bytes,
                    )
                    forensics.signature_stamp_analysis = sig_stamp

                    # Optional PPStructureV3 table extraction when enabled
                    if self._table_extractor.is_ready:
                        import pymupdf as fitz
                        from app.modules.ocr.pdf_processor import render_pdf_page_to_bgr

                        doc = fitz.open(str(tmp_path))
                        try:
                            for idx in range(min(doc.page_count, self._settings.max_pdf_pages)):
                                bgr = render_pdf_page_to_bgr(doc[idx], dpi=180, max_dimension=2000)
                                ts, raw = self._table_extractor.extract_tables_from_bgr(bgr, page_number=idx + 1)
                                table_subjects.extend(ts)
                                structured_tables.extend(raw)
                        finally:
                            doc.close()
            finally:
                if tmp_path is not None:
                    try:
                        tmp_path.unlink(missing_ok=True)
                    except OSError:
                        logger.warning("Failed to delete temporary PDF file.")
        else:
            if not self._ocr_engine.is_ready:
                raise OCREngineError(
                    "OCR engine is not initialized; cannot process image documents."
                )
            import cv2
            import numpy as np

            page_result = process_image_bytes(
                document.content,
                self._ocr_engine,
                self._settings,
                page_number=1,
            )
            pages = [page_result]
            warnings.extend(page_result.warnings)
            qr_codes = detect_qr_codes_in_image_bytes(document.content)
            forensics = analyze_image_forensics(document.content)
            arr = np.frombuffer(document.content, dtype=np.uint8)
            img_bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
            if img_bgr is not None:
                ref_sig = cv2.imdecode(np.frombuffer(reference_signature_bytes, dtype=np.uint8), cv2.IMREAD_COLOR) if reference_signature_bytes else None
                ref_stamp = cv2.imdecode(np.frombuffer(reference_stamp_bytes, dtype=np.uint8), cv2.IMREAD_COLOR) if reference_stamp_bytes else None
                forensics.signature_stamp_analysis = analyze_signatures_and_stamps(
                    [img_bgr],
                    reference_signature_bgr=ref_sig,
                    reference_stamp_bgr=ref_stamp,
                    include_previews=True,
                )
                if self._table_extractor.is_ready:
                    table_subjects, structured_tables = self._table_extractor.extract_tables_from_bgr(
                        img_bgr, page_number=1
                    )

        extraction, extraction_warnings = self._extractor.extract(pages)
        warnings.extend(extraction_warnings)

        # Merge PPStructureV3 subject rows when rule-based extraction missed them or lacked components
        if table_subjects:
            if not extraction.subjects:
                extraction.subjects = table_subjects
            else:
                existing_keys = {
                    (s.subject_code or s.subject_name).strip().lower()
                    for s in extraction.subjects
                }
                for ts in table_subjects:
                    k = (ts.subject_code or ts.subject_name).strip().lower()
                    if k not in existing_keys:
                        extraction.subjects.append(ts)
                        existing_keys.add(k)

        raw_text = "\n\n".join(page.text for page in pages if page.text).strip()
        all_blocks = [block for page in pages for block in page.blocks]
        avg_conf = compute_average_confidence(all_blocks)

        # Conditional secondary VLM fallback (disabled by default; never overrides high-confidence fields)
        extraction, fallback_warnings = self._vlm_fallback.apply(
            pages, extraction, avg_conf
        )
        warnings.extend(fallback_warnings)

        elapsed_ms = int((time.perf_counter() - started) * 1000)
        logger.info(
            "OCR analysis completed: format=%s pages=%d blocks=%d qrs=%d tables=%d warnings=%d ms=%d",
            document.format,
            len(pages),
            len(all_blocks),
            len(qr_codes),
            len(structured_tables),
            len(warnings),
            elapsed_ms,
        )

        return OCRAnalysisResponse(
            success=True,
            document=DocumentMetadata(
                format=document.format,
                page_count=len(pages),
                filename=document.filename,
                size_bytes=document.size_bytes,
                mime_type=document.mime_type,
            ),
            extraction=extraction,
            raw_text=raw_text,
            average_confidence=avg_conf,
            pages=pages,
            qr_codes=qr_codes,
            structured_tables=structured_tables,
            forensics=forensics,
            warnings=warnings,
            extractor=self._extractor.name,
            processing_ms=elapsed_ms,
        )

