from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

FieldMatchStatus = Literal["MATCH", "MISMATCH", "INCONCLUSIVE", "NOT_AVAILABLE"]


class FieldComparisonResult(BaseModel):
    uploaded: Any = None
    original: Any = None
    uploaded_normalized: Any = None
    original_normalized: Any = None
    uploaded_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    original_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    status: FieldMatchStatus
    reason: str | None = None


class SubjectComparisonItem(BaseModel):
    subject_key: str
    subject_name_uploaded: str | None = None
    subject_name_original: str | None = None
    marks_uploaded: float | None = None
    marks_original: float | None = None
    max_marks_uploaded: float | None = None
    max_marks_original: float | None = None
    grade_uploaded: str | None = None
    grade_original: str | None = None
    status: FieldMatchStatus
    reason: str | None = None


class SuspiciousRegion(BaseModel):
    page_number: int = Field(ge=1)
    bbox: list[int]  # [x, y, width, height] in aligned comparison image coordinates
    normalized_bbox: list[float]  # [x/W, y/H, w/W, h/H]
    area_ratio: float = Field(ge=0.0, le=1.0)
    mean_diff: float = Field(ge=0.0, le=1.0)
    severity: Literal["low", "medium", "high"]


class VisualPageAnalysis(BaseModel):
    page_number: int = Field(ge=1)
    compared: bool
    alignment_method: str | None = None
    alignment_quality: float | None = Field(default=None, ge=0.0, le=1.0)
    ssim_score: float | None = Field(default=None, ge=-1.0, le=1.0)
    suspicious_regions: list[SuspiciousRegion] = Field(default_factory=list)
    diff_map_base64: str | None = None
    warnings: list[str] = Field(default_factory=list)


class VisualAnalysisResult(BaseModel):
    status: Literal["COMPLETED", "PARTIAL", "FAILED", "SKIPPED"]
    overall_ssim_score: float | None = Field(default=None, ge=-1.0, le=1.0)
    uploaded_page_count: int = 0
    original_page_count: int = 0
    pages: list[VisualPageAnalysis] = Field(default_factory=list)
    suspicious_regions: list[SuspiciousRegion] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    disclaimer: str = (
        "Visual comparison is an indicator for review, not a standalone fraud verdict."
    )


class ComparisonResponse(BaseModel):
    comparison_status: Literal["COMPLETED", "PARTIAL", "FAILED"]
    field_results: dict[str, FieldComparisonResult]
    subject_results: list[SubjectComparisonItem] = Field(default_factory=list)
    summary: dict[str, int]
    visual_analysis: VisualAnalysisResult
    warnings: list[str] = Field(default_factory=list)

