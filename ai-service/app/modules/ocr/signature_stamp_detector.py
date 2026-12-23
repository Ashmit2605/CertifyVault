from __future__ import annotations

import base64
import logging
from pathlib import Path

import cv2
import numpy as np

from app.core.config import Settings
from app.modules.ocr.pdf_processor import open_pdf_safely, render_pdf_page_to_bgr
from app.modules.ocr.schemas import SignatureStampAnalysis, VisualRegionMatch

logger = logging.getLogger(__name__)


def _encode_crop_png(crop_bgr: np.ndarray, max_dim: int = 360) -> str:
    h, w = crop_bgr.shape[:2]
    if max(h, w) > max_dim:
        scale = max_dim / float(max(h, w))
        crop_bgr = cv2.resize(
            crop_bgr,
            (max(1, int(w * scale)), max(1, int(h * scale))),
            interpolation=cv2.INTER_AREA,
        )
    ok, buf = cv2.imencode(".png", crop_bgr)
    return base64.b64encode(buf.tobytes()).decode("ascii") if ok else ""


def _normalize_patch(bgr: np.ndarray, size: tuple[int, int] = (240, 120)) -> np.ndarray:
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY) if bgr.ndim == 3 else bgr
    _, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    coords = cv2.findNonZero(binary)
    if coords is not None:
        x, y, w, h = cv2.boundingRect(coords)
        binary = binary[y : y + h, x : x + w]
    return cv2.resize(binary, size, interpolation=cv2.INTER_AREA)


def compute_patch_similarity(uploaded_bgr: np.ndarray, reference_bgr: np.ndarray) -> float:
    """Lightweight geometric/structural similarity between normalized signature or stamp patches."""
    up_norm = _normalize_patch(uploaded_bgr)
    ref_norm = _normalize_patch(reference_bgr)

    # 1. Normalized ink overlap (IoU-like dice score)
    up_bin = (up_norm > 64).astype(np.float32)
    ref_bin = (ref_norm > 64).astype(np.float32)
    denom = float(up_bin.sum() + ref_bin.sum())
    dice = (2.0 * float((up_bin * ref_bin).sum()) / denom) if denom > 0 else 0.0

    # 2. Hu moments shape similarity (invariant to mild scale/translation)
    up_m = cv2.moments(up_bin)
    ref_m = cv2.moments(ref_bin)
    hu_sim = 0.0
    if up_m["m00"] > 0 and ref_m["m00"] > 0:
        dist = float(cv2.matchShapes(up_bin.astype(np.uint8), ref_bin.astype(np.uint8), cv2.CONTOURS_MATCH_I1, 0))
        hu_sim = 1.0 / (1.0 + dist)

    # 3. Color histogram correlation (useful for blue/red institutional stamps)
    up_hsv = cv2.cvtColor(cv2.resize(uploaded_bgr, (160, 160)), cv2.COLOR_BGR2HSV)
    ref_hsv = cv2.cvtColor(cv2.resize(reference_bgr, (160, 160)), cv2.COLOR_BGR2HSV)
    h1 = cv2.calcHist([up_hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
    h2 = cv2.calcHist([ref_hsv], [0, 1], None, [16, 16], [0, 180, 0, 256])
    cv2.normalize(h1, h1)
    cv2.normalize(h2, h2)
    hist_corr = max(0.0, float(cv2.compareHist(h1, h2, cv2.HISTCMP_CORREL)))

    combined = 0.50 * dice + 0.30 * hu_sim + 0.20 * hist_corr
    return round(max(0.0, min(1.0, combined)), 4)


def detect_stamps_in_bgr(
    image_bgr: np.ndarray,
    page_number: int = 1,
    include_preview: bool = True,
) -> list[VisualRegionMatch]:
    """Detect colored circular/rectangular institutional seals or stamps using HSV saturation."""
    h, w = image_bgr.shape[:2]
    page_area = float(max(1, h * w))
    hsv = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2HSV)
    # Stamps/seals typically carry blue, purple, red, or green ink with moderate-high saturation
    sat_mask = cv2.inRange(hsv, (0, 65, 35), (180, 255, 240))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    closed = cv2.morphologyEx(sat_mask, cv2.MORPH_CLOSE, kernel)

    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    matches: list[VisualRegionMatch] = []
    for cnt in contours:
        x, y, bw, bh = cv2.boundingRect(cnt)
        area = float(bw * bh)
        if area < page_area * 0.004 or area > page_area * 0.22:
            continue
        aspect = bw / max(1.0, float(bh))
        if not (0.55 <= aspect <= 1.85):
            continue
        cnt_area = cv2.contourArea(cnt)
        fill_ratio = cnt_area / max(1.0, area)
        if fill_ratio < 0.12:
            continue
        crop = image_bgr[y : y + bh, x : x + bw]
        conf = min(0.95, round(0.45 + fill_ratio * 0.4, 3))
        matches.append(
            VisualRegionMatch(
                region_type="stamp",
                page_number=page_number,
                bbox=[int(x), int(y), int(bw), int(bh)],
                normalized_bbox=[round(x / w, 4), round(y / h, 4), round(bw / w, 4), round(bh / h, 4)],
                confidence=conf,
                preview_base64=_encode_crop_png(crop) if include_preview else None,
            )
        )
    matches.sort(key=lambda m: m.confidence, reverse=True)
    return matches[:4]


def detect_signatures_in_bgr(
    image_bgr: np.ndarray,
    page_number: int = 1,
    include_preview: bool = True,
) -> list[VisualRegionMatch]:
    """Detect candidate handwritten/scanned signature regions in the lower portion of a page."""
    h, w = image_bgr.shape[:2]
    # Signatures appear predominantly in the bottom 45% of certificates
    y_start = int(h * 0.55)
    roi = image_bgr[y_start:h, :]
    roi_h, roi_w = roi.shape[:2]
    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    # Dark ink strokes connected horizontally
    _, thresh = cv2.threshold(gray, 160, 255, cv2.THRESH_BINARY_INV)
    horiz_kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (22, 6))
    dilated = cv2.dilate(thresh, horiz_kernel, iterations=1)

    contours, _ = cv2.findContours(dilated, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    matches: list[VisualRegionMatch] = []
    roi_area = float(max(1, roi_h * roi_w))
    for cnt in contours:
        x, y, bw, bh = cv2.boundingRect(cnt)
        area = float(bw * bh)
        if area < roi_area * 0.004 or area > roi_area * 0.20:
            continue
        aspect = bw / max(1.0, float(bh))
        if not (1.6 <= aspect <= 7.5):
            continue
        if bh < 18 or bw < 60:
            continue
        patch_thresh = thresh[y : y + bh, x : x + bw]
        ink_density = float((patch_thresh > 0).mean())
        # Signatures are sparse strokes (unlike solid borders or heavy dense text blocks)
        if not (0.03 <= ink_density <= 0.38):
            continue
        abs_y = y_start + y
        crop = image_bgr[abs_y : abs_y + bh, x : x + bw]
        conf = min(0.88, round(0.4 + (1.0 - abs(ink_density - 0.14) * 2.0) * 0.35, 3))
        matches.append(
            VisualRegionMatch(
                region_type="signature",
                page_number=page_number,
                bbox=[int(x), int(abs_y), int(bw), int(bh)],
                normalized_bbox=[
                    round(x / w, 4),
                    round(abs_y / h, 4),
                    round(bw / w, 4),
                    round(bh / h, 4),
                ],
                confidence=max(0.25, conf),
                preview_base64=_encode_crop_png(crop) if include_preview else None,
            )
        )
    matches.sort(key=lambda m: m.confidence, reverse=True)
    return matches[:4]


def _classify_similarity(sim: float) -> str:
    if sim >= 0.72:
        return "MATCH"
    if sim >= 0.48:
        return "SUSPICIOUS"
    return "MISMATCH"


def analyze_signatures_and_stamps(
    page_images_bgr: list[np.ndarray],
    reference_signature_bgr: np.ndarray | None = None,
    reference_stamp_bgr: np.ndarray | None = None,
    include_previews: bool = True,
) -> SignatureStampAnalysis:
    """Detect visual signatures/stamps and compare against optional reference patches."""
    sigs: list[VisualRegionMatch] = []
    stamps: list[VisualRegionMatch] = []
    notes: list[str] = []

    for idx, bgr in enumerate(page_images_bgr):
        pnum = idx + 1
        sigs.extend(detect_signatures_in_bgr(bgr, page_number=pnum, include_preview=include_previews))
        stamps.extend(detect_stamps_in_bgr(bgr, page_number=pnum, include_preview=include_previews))

    sig_sim: float | None = None
    stamp_sim: float | None = None
    ref_performed = False

    if reference_signature_bgr is not None and sigs:
        ref_performed = True
        best = 0.0
        for idx, bgr in enumerate(page_images_bgr):
            for match in sigs:
                if match.page_number != idx + 1:
                    continue
                x, y, bw, bh = match.bbox
                crop = bgr[y : y + bh, x : x + bw]
                best = max(best, compute_patch_similarity(crop, reference_signature_bgr))
        sig_sim = best
        sig_status = _classify_similarity(best)
        notes.append(f"Visual signature similarity against reference: {best:.2f} ({sig_status}).")
    elif not sigs:
        sig_status = "NOT_DETECTED"
    else:
        sig_status = "NOT_AVAILABLE"
        notes.append("Candidate signature region(s) detected, but no approved reference signature was supplied.")

    if reference_stamp_bgr is not None and stamps:
        ref_performed = True
        best = 0.0
        for idx, bgr in enumerate(page_images_bgr):
            for match in stamps:
                if match.page_number != idx + 1:
                    continue
                x, y, bw, bh = match.bbox
                crop = bgr[y : y + bh, x : x + bw]
                best = max(best, compute_patch_similarity(crop, reference_stamp_bgr))
        stamp_sim = best
        stamp_status = _classify_similarity(best)
        notes.append(f"Visual stamp/seal similarity against reference: {best:.2f} ({stamp_status}).")
    elif not stamps:
        stamp_status = "NOT_DETECTED"
    else:
        stamp_status = "NOT_AVAILABLE"
        notes.append("Candidate stamp/seal region(s) detected, but no approved reference stamp was supplied.")

    return SignatureStampAnalysis(
        signature_status=sig_status,  # type: ignore[arg-type]
        stamp_status=stamp_status,  # type: ignore[arg-type]
        signature_similarity=sig_sim,
        stamp_similarity=stamp_sim,
        detected_signatures=sigs[:4],
        detected_stamps=stamps[:4],
        reference_comparison_performed=ref_performed,
        notes=notes,
    )


def analyze_pdf_signatures_and_stamps(
    pdf_path: Path,
    settings: Settings,
    reference_signature_bytes: bytes | None = None,
    reference_stamp_bytes: bytes | None = None,
) -> SignatureStampAnalysis:
    doc = open_pdf_safely(pdf_path, settings)
    try:
        pages = [
            render_pdf_page_to_bgr(doc[i], dpi=150, max_dimension=1800)
            for i in range(min(doc.page_count, 5))
        ]
    finally:
        doc.close()

    def _decode(data: bytes | None) -> np.ndarray | None:
        if not data:
            return None
        arr = np.frombuffer(data, dtype=np.uint8)
        return cv2.imdecode(arr, cv2.IMREAD_COLOR)

    return analyze_signatures_and_stamps(
        pages,
        reference_signature_bgr=_decode(reference_signature_bytes),
        reference_stamp_bgr=_decode(reference_stamp_bytes),
        include_previews=True,
    )
