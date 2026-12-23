from __future__ import annotations

import base64
import io
import logging

import cv2
import numpy as np
from PIL import Image, ImageOps
from skimage.metrics import structural_similarity as ssim

from app.core.config import Settings
from app.modules.comparison.document_alignment import align_document_page
from app.modules.comparison.schemas import (
    SuspiciousRegion,
    VisualAnalysisResult,
    VisualPageAnalysis,
)
from app.modules.ocr.pdf_processor import open_pdf_safely, render_pdf_page_to_bgr
from app.utils.file_validation import ValidatedDocument

logger = logging.getLogger(__name__)


def _document_to_bgr_pages(
    doc: ValidatedDocument,
    settings: Settings,
) -> list[np.ndarray]:
    if doc.format == "pdf":
        pdf = open_pdf_safely(doc.content, settings)
        try:
            return [
                render_pdf_page_to_bgr(
                    pdf[idx],
                    dpi=min(settings.pdf_render_dpi, 180),
                    max_dimension=settings.visual_max_dimension,
                )
                for idx in range(pdf.page_count)
            ]
        finally:
            pdf.close()

    Image.MAX_IMAGE_PIXELS = settings.max_image_pixels
    with Image.open(io.BytesIO(doc.content)) as img:
        transposed = ImageOps.exif_transpose(img).convert("RGB")
        rgb = np.asarray(transposed)
    return [cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)]


def _normalize_for_visual_diff(image_bgr: np.ndarray) -> np.ndarray:
    """Normalize luminance and lightly smooth to tolerate printing/compression jitter."""
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    # Match histogram spread without amplifying pure white backgrounds
    normalized = cv2.normalize(gray, None, alpha=0, beta=255, norm_type=cv2.NORM_MINMAX)
    return cv2.GaussianBlur(normalized, (3, 3), 0)


def _encode_diff_preview_base64(
    aligned_bgr: np.ndarray,
    regions: list[SuspiciousRegion],
) -> str:
    """Create a compact PNG overlay highlighting suspicious regions."""
    overlay = aligned_bgr.copy()
    for region in regions:
        x, y, w, h = region.bbox
        color = (0, 0, 220) if region.severity == "high" else (
            (0, 140, 255) if region.severity == "medium" else (0, 215, 255)
        )
        cv2.rectangle(overlay, (x, y), (x + w, y + h), color, 2)

    h, w = overlay.shape[:2]
    max_preview = 960
    if max(h, w) > max_preview:
        scale = max_preview / float(max(h, w))
        overlay = cv2.resize(
            overlay,
            (max(1, int(w * scale)), max(1, int(h * scale))),
            interpolation=cv2.INTER_AREA,
        )
    ok, encoded = cv2.imencode(".png", overlay)
    if not ok:
        return ""
    return base64.b64encode(encoded.tobytes()).decode("ascii")


def compare_document_visuals(
    uploaded_doc: ValidatedDocument,
    original_doc: ValidatedDocument,
    settings: Settings,
    include_diff_map: bool = False,
) -> VisualAnalysisResult:
    """Compare uploaded and original document pages using alignment and SSIM."""
    warnings: list[str] = []
    try:
        uploaded_pages = _document_to_bgr_pages(uploaded_doc, settings)
        original_pages = _document_to_bgr_pages(original_doc, settings)
    except Exception as exc:
        logger.warning("Visual comparison rendering failed: %s", type(exc).__name__)
        return VisualAnalysisResult(
            status="FAILED",
            warnings=[f"Could not render documents for visual comparison: {type(exc).__name__}."],
        )

    if len(uploaded_pages) != len(original_pages):
        warnings.append(
            f"Page count mismatch: uploaded has {len(uploaded_pages)} page(s), original has {len(original_pages)} page(s)."
        )

    shared_count = min(len(uploaded_pages), len(original_pages))
    page_results: list[VisualPageAnalysis] = []
    all_regions: list[SuspiciousRegion] = []
    ssim_scores: list[float] = []

    for idx in range(shared_count):
        page_number = idx + 1
        orig_bgr = original_pages[idx]
        up_bgr = uploaded_pages[idx]

        # Match target dimension cap consistently
        oh, ow = orig_bgr.shape[:2]
        if max(oh, ow) > settings.visual_max_dimension:
            scale = settings.visual_max_dimension / float(max(oh, ow))
            orig_bgr = cv2.resize(
                orig_bgr,
                (max(1, int(ow * scale)), max(1, int(oh * scale))),
                interpolation=cv2.INTER_AREA,
            )

        alignment = align_document_page(
            up_bgr, orig_bgr, max_dimension=settings.visual_max_dimension
        )
        page_warnings = list(alignment.warnings)

        ref_gray = _normalize_for_visual_diff(orig_bgr)
        up_gray = _normalize_for_visual_diff(alignment.aligned_bgr)

        score, diff_map = ssim(ref_gray, up_gray, full=True, data_range=255)
        score = float(round(score, 4))
        ssim_scores.append(score)

        # Convert similarity (1=identical, 0=different) to difference [0..255]
        diff_u8 = np.clip((1.0 - diff_map) * 255.0, 0, 255).astype(np.uint8)
        # Threshold and group nearby character-stroke differences while dropping isolated speckles
        _, binary = cv2.threshold(diff_u8, 55, 255, cv2.THRESH_BINARY)
        open_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
        close_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (9, 5))
        binary = cv2.morphologyEx(binary, cv2.MORPH_OPEN, open_kernel)
        binary = cv2.morphologyEx(binary, cv2.MORPH_CLOSE, close_kernel)

        # Ignore thin outer border (common scanner/crop edge artifacts)
        img_h, img_w = binary.shape[:2]
        margin_x = max(2, int(img_w * 0.015))
        margin_y = max(2, int(img_h * 0.015))
        binary[:margin_y, :] = 0
        binary[-margin_y:, :] = 0
        binary[:, :margin_x] = 0
        binary[:, -margin_x:] = 0

        contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        page_area = float(max(1, img_w * img_h))
        min_area = page_area * settings.visual_diff_min_area_ratio

        regions: list[SuspiciousRegion] = []
        for contour in contours:
            x, y, w, h = cv2.boundingRect(contour)
            box_area = float(w * h)
            if box_area < min_area:
                continue
            roi = diff_u8[y : y + h, x : x + w]
            mean_diff = float(roi.mean() / 255.0)
            if mean_diff < 0.18:
                continue
            area_ratio = round(box_area / page_area, 5)
            severity = "high" if mean_diff >= 0.55 else ("medium" if mean_diff >= 0.38 else "low")
            regions.append(
                SuspiciousRegion(
                    page_number=page_number,
                    bbox=[int(x), int(y), int(w), int(h)],
                    normalized_bbox=[
                        round(x / img_w, 4),
                        round(y / img_h, 4),
                        round(w / img_w, 4),
                        round(h / img_h, 4),
                    ],
                    area_ratio=area_ratio,
                    mean_diff=round(mean_diff, 4),
                    severity=severity,
                )
            )

        regions.sort(key=lambda r: (r.mean_diff * r.area_ratio), reverse=True)
        regions = regions[: settings.visual_diff_max_regions]

        diff_b64 = (
            _encode_diff_preview_base64(alignment.aligned_bgr, regions)
            if include_diff_map and regions
            else None
        )

        if score < settings.visual_ssim_threshold:
            page_warnings.append(
                f"Page {page_number} structural similarity ({score:.3f}) is below threshold ({settings.visual_ssim_threshold:.2f})."
            )

        page_results.append(
            VisualPageAnalysis(
                page_number=page_number,
                compared=True,
                alignment_method=alignment.method,
                alignment_quality=alignment.quality,
                ssim_score=score,
                suspicious_regions=regions,
                diff_map_base64=diff_b64 or None,
                warnings=page_warnings,
            )
        )
        all_regions.extend(regions)
        warnings.extend(page_warnings)

    overall_ssim = round(sum(ssim_scores) / len(ssim_scores), 4) if ssim_scores else None
    status = "COMPLETED" if len(uploaded_pages) == len(original_pages) else "PARTIAL"

    return VisualAnalysisResult(
        status=status,
        overall_ssim_score=overall_ssim,
        uploaded_page_count=len(uploaded_pages),
        original_page_count=len(original_pages),
        pages=page_results,
        suspicious_regions=all_regions,
        warnings=warnings,
    )

