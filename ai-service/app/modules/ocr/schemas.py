from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class DocumentMetadata(BaseModel):
    format: Literal["pdf", "png", "jpg", "jpeg"]
    page_count: int = Field(ge=1)
    filename: str | None = None
    size_bytes: int | None = None
    mime_type: str | None = None


class ExtractedField(BaseModel):
    value: Any = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    raw_text: str | None = None
    page_number: int | None = Field(default=None, ge=1)


class SubjectResult(BaseModel):
    subject_code: str | None = None
    subject_name: str
    marks_obtained: float | None = None
    max_marks: float | None = None
    internal_marks: float | None = None
    external_marks: float | None = None
    practical_marks: float | None = None
    credits: float | None = None
    grade: str | None = None
    result_status: str | None = None
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    raw_text: str | None = None
    page_number: int | None = Field(default=None, ge=1)


class AcademicExtraction(BaseModel):
    student_name: ExtractedField = Field(default_factory=ExtractedField)
    prn: ExtractedField = Field(default_factory=ExtractedField)
    institution_name: ExtractedField = Field(default_factory=ExtractedField)
    university_name: ExtractedField = Field(default_factory=ExtractedField)
    course: ExtractedField = Field(default_factory=ExtractedField)
    department: ExtractedField = Field(default_factory=ExtractedField)
    semester: ExtractedField = Field(default_factory=ExtractedField)
    examination_name: ExtractedField = Field(default_factory=ExtractedField)
    academic_year: ExtractedField = Field(default_factory=ExtractedField)
    issue_date: ExtractedField = Field(default_factory=ExtractedField)
    certificate_number: ExtractedField = Field(default_factory=ExtractedField)
    certificate_id: ExtractedField = Field(default_factory=ExtractedField)
    certificate_type: ExtractedField = Field(default_factory=ExtractedField)
    subjects: list[SubjectResult] = Field(default_factory=list)
    total_marks: ExtractedField = Field(default_factory=ExtractedField)
    max_total_marks: ExtractedField = Field(default_factory=ExtractedField)
    percentage: ExtractedField = Field(default_factory=ExtractedField)
    sgpa: ExtractedField = Field(default_factory=ExtractedField)
    cgpa: ExtractedField = Field(default_factory=ExtractedField)
    result_status: ExtractedField = Field(default_factory=ExtractedField)
    authorized_signatory: ExtractedField = Field(default_factory=ExtractedField)


class TextBlock(BaseModel):
    text: str
    bbox: list[list[float]]  # 4-point polygon [[x1,y1], [x2,y2], [x3,y3], [x4,y4]]
    confidence: float = Field(ge=0.0, le=1.0)
    source: Literal["text_layer", "ocr"]
    # These values are available for embedded PDF text. They are intentionally
    # optional because image OCR does not contain font metadata.
    font_name: str | None = None
    font_size: float | None = Field(default=None, gt=0)
    font_weight: Literal["normal", "bold"] | None = None
    font_style: Literal["normal", "italic"] | None = None
    font_color: str | None = None


class PageResult(BaseModel):
    page_number: int = Field(ge=1)
    width: float
    height: float
    extraction_method: Literal["text_layer", "ocr", "hybrid"]
    text: str
    average_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    rotation_corrected_degrees: int = 0
    blocks: list[TextBlock] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class DetectedQRCode(BaseModel):
    page_number: int = Field(ge=1)
    data: str
    sha256_hash: str
    bbox: list[list[float]] = Field(default_factory=list)


class PdfMetadataInfo(BaseModel):
    producer: str | None = None
    creator: str | None = None
    author: str | None = None
    title: str | None = None
    creation_date: str | None = None
    modification_date: str | None = None


class PdfDigitalSignatureInfo(BaseModel):
    field_name: str | None = None
    subfilter: str | None = None
    signer_name: str | None = None
    issuer_name: str | None = None
    reason: str | None = None
    signing_time: str | None = None
    valid_from: str | None = None
    valid_to: str | None = None
    cryptographically_intact: bool | None = None
    chain_trusted: bool | None = None
    revocation_status: str | None = None
    covers_full_document: bool = False
    modified_after_signing: bool = False
    validation_status: Literal[
        "VALID",
        "INVALID_SIGNATURE",
        "UNTRUSTED_CERT",
        "EXPIRED_OR_REVOKED",
        "MODIFIED_AFTER_SIGNING",
        "VALIDATION_UNAVAILABLE",
    ] = "VALIDATION_UNAVAILABLE"
    summary: str | None = None


class VisualRegionMatch(BaseModel):
    region_type: Literal["signature", "stamp"]
    page_number: int = Field(ge=1)
    bbox: list[int]  # [x, y, w, h]
    normalized_bbox: list[float]  # [x/W, y/H, w/W, h/H]
    confidence: float = Field(ge=0.0, le=1.0)
    preview_base64: str | None = None


class SignatureStampAnalysis(BaseModel):
    signature_status: Literal["MATCH", "SUSPICIOUS", "MISMATCH", "NOT_DETECTED", "NOT_AVAILABLE"] = "NOT_DETECTED"
    stamp_status: Literal["MATCH", "SUSPICIOUS", "MISMATCH", "NOT_DETECTED", "NOT_AVAILABLE"] = "NOT_DETECTED"
    signature_similarity: float | None = Field(default=None, ge=0.0, le=1.0)
    stamp_similarity: float | None = Field(default=None, ge=0.0, le=1.0)
    detected_signatures: list[VisualRegionMatch] = Field(default_factory=list)
    detected_stamps: list[VisualRegionMatch] = Field(default_factory=list)
    reference_comparison_performed: bool = False
    notes: list[str] = Field(default_factory=list)
    disclaimer: str = (
        "Visual signature and stamp similarity is supporting evidence only, not proof of authenticity."
    )


class ELAAnomalyRegion(BaseModel):
    source: Literal["uploaded_image", "pdf_embedded_image"]
    page_number: int = Field(ge=1)
    bbox: list[int]
    normalized_bbox: list[float]
    mean_error: float
    max_error: float
    severity: Literal["low", "medium", "high"]


class FontSpanAnomaly(BaseModel):
    page_number: int = Field(ge=1)
    text_sample: str
    font_name: str
    font_size: float
    baseline_y: float
    reason: str
    sensitive_field: bool = False


class FontAnalysisResult(BaseModel):
    analyzed: bool = False
    unique_fonts: list[str] = Field(default_factory=list)
    dominant_font: str | None = None
    dominant_font_size: float | None = None
    non_embedded_font_count: int = 0
    anomalies: list[FontSpanAnomaly] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)


class DocumentForensics(BaseModel):
    document_kind: Literal["pdf", "image"]
    metadata: PdfMetadataInfo | None = None
    suspicious_producer_detected: bool = False
    suspicious_producer_match: str | None = None
    modified_after_creation: bool = False
    eof_marker_count: int = 0
    has_incremental_updates: bool = False
    annotation_count: int = 0
    overlay_annotation_count: int = 0
    embedded_font_count: int = 0
    embedded_image_count: int = 0
    digital_signatures_present: bool = False
    digital_signature_overall_status: Literal[
        "VALID",
        "INVALID",
        "UNTRUSTED",
        "EXPIRED_OR_REVOKED",
        "UNSIGNED",
        "VALIDATION_UNAVAILABLE",
    ] = "UNSIGNED"
    digital_signatures: list[PdfDigitalSignatureInfo] = Field(default_factory=list)
    ela_mean_error: float | None = None
    ela_max_error: float | None = None
    ela_anomaly_detected: bool = False
    ela_heatmap_base64: str | None = None
    ela_regions: list[ELAAnomalyRegion] = Field(default_factory=list)
    font_analysis: FontAnalysisResult | None = None
    signature_stamp_analysis: SignatureStampAnalysis | None = None
    flags: list[str] = Field(default_factory=list)


class OCRAnalysisResponse(BaseModel):
    success: bool = True
    document: DocumentMetadata
    extraction: AcademicExtraction
    raw_text: str
    average_confidence: float | None = Field(default=None, ge=0.0, le=1.0)
    pages: list[PageResult] = Field(default_factory=list)
    qr_codes: list[DetectedQRCode] = Field(default_factory=list)
    structured_tables: list[dict[str, Any]] = Field(default_factory=list)
    forensics: DocumentForensics | None = None
    warnings: list[str] = Field(default_factory=list)
    extractor: str = "rule_based_v1"
    processing_ms: int = Field(default=0, ge=0)
    note: str = (
        "OCR confidence reflects text extraction confidence, not certificate authenticity."
    )


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    service: str
    version: str
    ocr_engine: dict[str, Any]

