from __future__ import annotations

import logging

from app.core.config import Settings
from app.modules.comparison.field_comparison import compare_extractions
from app.modules.comparison.schemas import ComparisonResponse, VisualAnalysisResult
from app.modules.comparison.visual_comparison import compare_document_visuals
from app.modules.ocr.schemas import AcademicExtraction
from app.utils.file_validation import ValidatedDocument

logger = logging.getLogger(__name__)


class ComparisonService:
    """Performs structured field comparison and visual document comparison."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def compare_fields_only(
        self,
        uploaded_extraction: AcademicExtraction,
        original_extraction: AcademicExtraction,
    ) -> ComparisonResponse:
        field_results, subject_results, summary = compare_extractions(
            uploaded_extraction, original_extraction
        )
        return ComparisonResponse(
            comparison_status="COMPLETED",
            field_results=field_results,
            subject_results=subject_results,
            summary=summary,
            visual_analysis=VisualAnalysisResult(
                status="SKIPPED",
                warnings=["Visual comparison was skipped because document files were not supplied."],
            ),
            warnings=[],
        )

    def compare_documents(
        self,
        uploaded_extraction: AcademicExtraction,
        original_extraction: AcademicExtraction,
        uploaded_doc: ValidatedDocument | None = None,
        original_doc: ValidatedDocument | None = None,
        include_diff_map: bool = False,
    ) -> ComparisonResponse:
        field_results, subject_results, summary = compare_extractions(
            uploaded_extraction, original_extraction
        )
        warnings: list[str] = []

        if uploaded_doc is not None and original_doc is not None:
            visual_analysis = compare_document_visuals(
                uploaded_doc=uploaded_doc,
                original_doc=original_doc,
                settings=self._settings,
                include_diff_map=include_diff_map,
            )
            warnings.extend(visual_analysis.warnings)
            status = (
                "COMPLETED"
                if visual_analysis.status == "COMPLETED"
                else "PARTIAL"
            )
        else:
            visual_analysis = VisualAnalysisResult(
                status="SKIPPED",
                warnings=["Both documents are required for visual comparison."],
            )
            status = "COMPLETED"

        logger.info(
            "Comparison completed: match=%d mismatch=%d inconclusive=%d visual=%s regions=%d",
            summary["MATCH"],
            summary["MISMATCH"],
            summary["INCONCLUSIVE"],
            visual_analysis.status,
            len(visual_analysis.suspicious_regions),
        )

        return ComparisonResponse(
            comparison_status=status,
            field_results=field_results,
            subject_results=subject_results,
            summary=summary,
            visual_analysis=visual_analysis,
            warnings=warnings,
        )

    def compare_visual_only(
        self,
        uploaded_doc: ValidatedDocument,
        original_doc: ValidatedDocument,
        include_diff_map: bool = False,
    ) -> VisualAnalysisResult:
        return compare_document_visuals(
            uploaded_doc=uploaded_doc,
            original_doc=original_doc,
            settings=self._settings,
            include_diff_map=include_diff_map,
        )

