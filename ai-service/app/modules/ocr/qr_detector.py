from __future__ import annotations

import hashlib
import logging
from pathlib import Path

import cv2
import numpy as np
import pymupdf as fitz

from app.core.config import Settings
from app.modules.ocr.pdf_processor import open_pdf_safely, render_pdf_page_to_bgr
from app.modules.ocr.schemas import DetectedQRCode

logger = logging.getLogger(__name__)


def _sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _points_to_bbox(points: np.ndarray | None, offset_x: int = 0, offset_y: int = 0) -> list[list[float]]:
    if points is None:
        return []
    arr = np.asarray(points, dtype=float)
    if arr.ndim == 3:
        arr = arr[0]
    if arr.ndim != 2 or arr.shape[1] != 2:
        return []
    return [
        [round(float(x) + offset_x, 2), round(float(y) + offset_y, 2)]
        for x, y in arr.tolist()
    ]


def _decode_from_array(
    image: np.ndarray,
    detector: cv2.QRCodeDetector,
    offset_x: int = 0,
    offset_y: int = 0,
) -> list[tuple[str, list[list[float]]]]:
    found: list[tuple[str, list[list[float]]]] = []
    try:
        ok, decoded_info, points, _ = detector.detectAndDecodeMulti(image)
        if ok and decoded_info:
            for idx, data in enumerate(decoded_info):
                text = (data or "").strip()
                if not text:
                    continue
                pts = points[idx] if points is not None and idx < len(points) else None
                found.append((text, _points_to_bbox(pts, offset_x, offset_y)))
    except cv2.error:
        pass

    if not found:
        try:
            data, points, _ = detector.detectAndDecode(image)
            text = (data or "").strip()
            if text:
                found.append((text, _points_to_bbox(points, offset_x, offset_y)))
        except cv2.error:
            pass
    return found


def detect_qr_codes_in_bgr(
    image_bgr: np.ndarray,
    page_number: int = 1,
) -> list[DetectedQRCode]:
    """Detect and decode QR codes on a single BGR page image.

    Tries full-frame color, grayscale, adaptive-threshold, sharpened, and quadrant
    crops (since certificate QR codes are often small in a corner).
    """
    detector = cv2.QRCodeDetector()
    seen: dict[str, DetectedQRCode] = {}

    def _record(items: list[tuple[str, list[list[float]]]]) -> None:
        for text, bbox in items:
            qr_hash = _sha256_hex(text)
            if qr_hash not in seen:
                seen[qr_hash] = DetectedQRCode(
                    page_number=page_number,
                    data=text,
                    sha256_hash=qr_hash,
                    bbox=bbox,
                )

    # 1. Full image passes (color -> gray -> adaptive threshold)
    _record(_decode_from_array(image_bgr, detector))
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)
    if not seen:
        _record(_decode_from_array(gray, detector))
    if not seen:
        # High-contrast threshold helps on scanned/faded QR codes
        thresh = cv2.adaptiveThreshold(
            gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 31, 9
        )
        _record(_decode_from_array(thresh, detector))

    # 2. Corner/quadrant upscaled passes (small corner QR codes on high-res pages)
    h, w = gray.shape[:2]
    if not seen and w >= 200 and h >= 200:
        half_w, half_h = w // 2, h // 2
        pad_x, pad_y = int(w * 0.08), int(h * 0.08)
        quadrants = [
            (max(0, half_w - pad_x), max(0, half_h - pad_y), w, h),  # bottom-right (common)
            (0, max(0, half_h - pad_y), min(w, half_w + pad_x), h),  # bottom-left
            (max(0, half_w - pad_x), 0, w, min(h, half_h + pad_y)),  # top-right
            (0, 0, min(w, half_w + pad_x), min(h, half_h + pad_y)),  # top-left
        ]
        for x1, y1, x2, y2 in quadrants:
            crop = gray[y1:y2, x1:x2]
            if crop.size == 0:
                continue
            upscaled = cv2.resize(crop, None, fx=2.0, fy=2.0, interpolation=cv2.INTER_CUBIC)
            items = _decode_from_array(upscaled, detector)
            if items:
                adjusted: list[tuple[str, list[list[float]]]] = []
                for text, bbox in items:
                    scaled_bbox = [
                        [round(pt[0] / 2.0 + x1, 2), round(pt[1] / 2.0 + y1, 2)]
                        for pt in bbox
                    ]
                    adjusted.append((text, scaled_bbox))
                _record(adjusted)

    # 3. Coarse rotation fallback if page may be rotated 90/180/270 degrees
    if not seen:
        for rot_code in (
            cv2.ROTATE_90_CLOCKWISE,
            cv2.ROTATE_180,
            cv2.ROTATE_90_COUNTERCLOCKWISE,
        ):
            rotated = cv2.rotate(gray, rot_code)
            items = _decode_from_array(rotated, detector)
            if items:
                _record([(text, []) for text, _ in items])
                break

    return list(seen.values())


def detect_qr_codes_in_pdf(
    pdf_path: Path,
    settings: Settings,
) -> list[DetectedQRCode]:
    """Render each PDF page and detect any embedded QR codes."""
    doc = open_pdf_safely(pdf_path, settings)
    all_qrs: list[DetectedQRCode] = []
    seen_hashes: set[str] = set()
    try:
        for idx in range(doc.page_count):
            page = doc[idx]
            bgr = render_pdf_page_to_bgr(
                page,
                dpi=max(settings.pdf_render_dpi, 220),
                max_dimension=max(settings.max_render_dimension, 2400),
            )
            page_qrs = detect_qr_codes_in_bgr(bgr, page_number=idx + 1)
            for qr in page_qrs:
                if qr.sha256_hash not in seen_hashes:
                    seen_hashes.add(qr.sha256_hash)
                    all_qrs.append(qr)
    except Exception as exc:
        logger.warning("QR detection in PDF encountered an error: %s", type(exc).__name__)
    finally:
        doc.close()
    return all_qrs


def detect_qr_codes_in_image_bytes(image_bytes: bytes) -> list[DetectedQRCode]:
    """Decode QR codes directly from image bytes."""
    try:
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if bgr is None:
            return []
        return detect_qr_codes_in_bgr(bgr, page_number=1)
    except Exception as exc:
        logger.warning("QR detection in image encountered an error: %s", type(exc).__name__)
        return []

