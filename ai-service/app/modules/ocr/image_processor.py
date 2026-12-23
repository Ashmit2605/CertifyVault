from __future__ import annotations

import io
import logging
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import Settings
from app.modules.ocr.engine import OCREngineError, PaddleOCREngine
from app.modules.ocr.schemas import PageResult, TextBlock
from app.utils.file_validation import FileValidationError

logger = logging.getLogger(__name__)


@dataclass
class PreparedImage:
    original_bgr: np.ndarray
    ocr_bgr: np.ndarray
    width: int
    height: int
    rotation_corrected_degrees: int
    warnings: list[str]


def _estimate_skew_angle(gray: np.ndarray) -> float:
    """Estimate small skew angles (-15..15 deg) using horizontal text contours."""
    try:
        edges = cv2.Canny(gray, 50, 150, apertureSize=3)
        lines = cv2.HoughLinesP(
            edges,
            rho=1,
            theta=np.pi / 180,
            threshold=80,
            minLineLength=max(40, gray.shape[1] // 10),
            maxLineGap=20,
        )
        if lines is None:
            return 0.0
        angles: list[float] = []
        for line in lines[:, 0]:
            x1, y1, x2, y2 = line
            dx = x2 - x1
            dy = y2 - y1
            if abs(dx) < 1:
                continue
            angle = float(np.degrees(np.arctan2(dy, dx)))
            if -15.0 <= angle <= 15.0:
                angles.append(angle)
        if len(angles) < 5:
            return 0.0
        median_angle = float(np.median(angles))
        if abs(median_angle) < 0.7 or abs(median_angle) > 15.0:
            return 0.0
        return median_angle
    except Exception:
        return 0.0


def _rotate_bound(image: np.ndarray, angle_deg: float) -> np.ndarray:
    """Rotate image without cropping corners, filling background with white."""
    h, w = image.shape[:2]
    center = (w / 2.0, h / 2.0)
    matrix = cv2.getRotationMatrix2D(center, angle_deg, 1.0)
    cos = abs(matrix[0, 0])
    sin = abs(matrix[0, 1])
    new_w = int((h * sin) + (w * cos))
    new_h = int((h * cos) + (w * sin))
    matrix[0, 2] += (new_w / 2.0) - center[0]
    matrix[1, 2] += (new_h / 2.0) - center[1]
    border_value = (255, 255, 255) if image.ndim == 3 else 255
    return cv2.warpAffine(
        image,
        matrix,
        (new_w, new_h),
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=border_value,
    )


def preprocess_bgr_for_ocr(
    image_bgr: np.ndarray,
    max_dimension: int,
    apply_deskew: bool = True,
) -> tuple[np.ndarray, int, list[str]]:
    """Preprocess an OpenCV BGR image for higher-quality PaddleOCR recognition."""
    warnings: list[str] = []
    work = image_bgr.copy()
    h, w = work.shape[:2]

    # Downscale oversized scans proportionally
    longest = max(h, w)
    if longest > max_dimension:
        scale = max_dimension / float(longest)
        work = cv2.resize(
            work,
            (max(1, int(w * scale)), max(1, int(h * scale))),
            interpolation=cv2.INTER_AREA,
        )
        warnings.append(
            f"Image resized from {w}x{h} to {work.shape[1]}x{work.shape[0]} for OCR."
        )

    gray = cv2.cvtColor(work, cv2.COLOR_BGR2GRAY)

    # Check blur/low quality indicator
    laplacian_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    if laplacian_var < 35.0:
        warnings.append(
            f"Low image sharpness detected (variance={laplacian_var:.1f}); OCR accuracy may be reduced."
        )

    # Gentle deskew if tilted
    rotation_deg = 0
    if apply_deskew:
        skew = _estimate_skew_angle(gray)
        if abs(skew) >= 0.7:
            work = _rotate_bound(work, skew)
            gray = cv2.cvtColor(work, cv2.COLOR_BGR2GRAY)
            rotation_deg = int(round(skew))
            warnings.append(f"Applied deskew rotation correction of {skew:.1f} degrees.")

    # Gentle denoising + CLAHE local contrast enhancement (keeps color-agnostic clarity for OCR)
    denoised = cv2.fastNlMeansDenoising(gray, None, h=7, templateWindowSize=7, searchWindowSize=21)
    clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
    enhanced = clahe.apply(denoised)
    enhanced_bgr = cv2.cvtColor(enhanced, cv2.COLOR_GRAY2BGR)

    return enhanced_bgr, rotation_deg, warnings


def decode_and_prepare_image(image_bytes: bytes, settings: Settings) -> PreparedImage:
    """Validate image bytes, fix EXIF orientation, and build OCR-ready image."""
    Image.MAX_IMAGE_PIXELS = settings.max_image_pixels
    warnings: list[str] = []

    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            if img.width * img.height > settings.max_image_pixels:
                raise FileValidationError(
                    "Image dimensions exceed the maximum allowed pixel count.",
                    status_code=400,
                )
            # Capture EXIF orientation before transposing
            exif = img.getexif()
            orientation = exif.get(274, 1) if exif else 1
            exif_rotation = {3: 180, 6: 90, 8: 270}.get(orientation, 0)
            transposed = ImageOps.exif_transpose(img)
            rgb = transposed.convert("RGB")
            rgb_arr = np.asarray(rgb)
    except Image.DecompressionBombError as exc:
        raise FileValidationError(
            "Image is too large or appears to be a decompression bomb.",
            status_code=400,
        ) from exc
    except (UnidentifiedImageError, OSError, SyntaxError) as exc:
        raise FileValidationError(
            "Uploaded image is corrupted or cannot be decoded.",
            status_code=400,
        ) from exc

    if exif_rotation:
        warnings.append(f"Corrected EXIF image orientation by {exif_rotation} degrees.")

    original_bgr = cv2.cvtColor(rgb_arr, cv2.COLOR_RGB2BGR)
    ocr_bgr, skew_deg, prep_warnings = preprocess_bgr_for_ocr(
        original_bgr,
        max_dimension=settings.max_render_dimension,
        apply_deskew=True,
    )
    warnings.extend(prep_warnings)

    return PreparedImage(
        original_bgr=original_bgr,
        ocr_bgr=ocr_bgr,
        width=original_bgr.shape[1],
        height=original_bgr.shape[0],
        rotation_corrected_degrees=exif_rotation + skew_deg,
        warnings=warnings,
    )


def compute_average_confidence(blocks: list[TextBlock]) -> float | None:
    if not blocks:
        return None
    total = sum(block.confidence for block in blocks)
    return round(total / len(blocks), 4)


def process_image_bytes(
    image_bytes: bytes,
    ocr_engine: PaddleOCREngine,
    settings: Settings,
    page_number: int = 1,
) -> PageResult:
    """Validate, preprocess, and run OCR on a single image."""
    prepared = decode_and_prepare_image(image_bytes, settings)
    blocks = run_ocr_on_bgr(prepared.ocr_bgr, ocr_engine)
    return PageResult(
        page_number=page_number,
        width=float(prepared.ocr_bgr.shape[1]),
        height=float(prepared.ocr_bgr.shape[0]),
        extraction_method="ocr",
        text="\n".join(block.text for block in blocks),
        average_confidence=compute_average_confidence(blocks),
        rotation_corrected_degrees=prepared.rotation_corrected_degrees,
        blocks=blocks,
        warnings=prepared.warnings,
    )


def run_ocr_on_bgr(image_bgr: np.ndarray, ocr_engine: PaddleOCREngine) -> list[TextBlock]:
    if not ocr_engine.is_ready:
        raise OCREngineError("OCR engine is not initialized.")
    return ocr_engine.recognize(image_bgr)

