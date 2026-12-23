from __future__ import annotations

import logging
from typing import Protocol

from app.core.config import Settings
from app.modules.ocr.schemas import AcademicExtraction, ExtractedField, PageResult

logger = logging.getLogger(__name__)


class VLMFallbackProvider(Protocol):
    """Modular adapter for optional secondary extraction (disabled by default)."""

    name: str

    def extract_missing_fields(
        self,
        pages: list[PageResult],
        current: AcademicExtraction,
    ) -> dict[str, ExtractedField]: ...


class ConditionalVLMFallback:
    """Safely triggers a configured VLM provider ONLY when enabled and OCR is weak.

    By default, external AI processing is completely disabled so no academic
    documents ever leave the private service boundary.
    """

    def __init__(
        self,
        settings: Settings,
        provider: VLMFallbackProvider | None = None,
    ) -> None:
        self._settings = settings
        self._provider = provider

    @property
    def is_enabled(self) -> bool:
        return bool(self._settings.enable_vlm_fallback and self._provider is not None)

    def should_trigger(
        self,
        extraction: AcademicExtraction,
        average_confidence: float | None,
    ) -> bool:
        if not self.is_enabled:
            return False
        if (
            average_confidence is not None
            and average_confidence < self._settings.vlm_fallback_confidence_threshold
        ):
            return True
        # Check if key identifiers are missing
        missing_key = (
            extraction.student_name.value is None
            or (extraction.prn.value is None and extraction.certificate_id.value is None)
            or extraction.course.value is None
        )
        return missing_key

    def apply(
        self,
        pages: list[PageResult],
        extraction: AcademicExtraction,
        average_confidence: float | None,
    ) -> tuple[AcademicExtraction, list[str]]:
        """Fill ONLY null or low-confidence fields; never overwrite high-confidence OCR."""
        if not self.should_trigger(extraction, average_confidence):
            return extraction, []

        assert self._provider is not None
        warnings: list[str] = []
        try:
            suggestions = self._provider.extract_missing_fields(pages, extraction)
        except Exception as exc:
            logger.warning("Optional VLM fallback failed: %s", type(exc).__name__)
            return extraction, ["Optional secondary extraction fallback failed; kept primary OCR results."]

        updated = extraction.model_copy(deep=True)
        applied_fields: list[str] = []
        threshold = self._settings.vlm_fallback_confidence_threshold

        for field_name, candidate in suggestions.items():
            if not hasattr(updated, field_name):
                continue
            existing = getattr(updated, field_name)
            if not isinstance(existing, ExtractedField):
                continue
            if candidate.value is None:
                continue
            # Never overwrite high-confidence primary OCR extraction automatically
            if existing.value is not None and (existing.confidence or 0.0) >= threshold:
                continue
            setattr(updated, field_name, candidate)
            applied_fields.append(field_name)

        if applied_fields:
            warnings.append(
                f"Optional fallback ({self._provider.name}) populated low-confidence/missing fields: {', '.join(applied_fields)}. Requires validation."
            )
        return updated, warnings

