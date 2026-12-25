from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache


def _parse_bool(value: str | None, default: bool) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_int(value: str | None, default: int, minimum: int = 1) -> int:
    if value is None:
        return default
    try:
        parsed = int(value.strip())
    except ValueError:
        return default
    return max(minimum, parsed)


def _parse_float(value: str | None, default: float, minimum: float = 0.0) -> float:
    if value is None:
        return default
    try:
        parsed = float(value.strip())
    except ValueError:
        return default
    return max(minimum, parsed)


@dataclass(frozen=True)
class Settings:
    """Runtime settings loaded from environment variables."""

    app_name: str = "CertifyVault AI OCR Service"
    app_version: str = "1.0.0"
    environment: str = "development"
    log_level: str = "INFO"

    # Internal service-to-service authentication
    service_token: str = ""
    allow_unauthenticated_dev: bool = False

    # Upload & PDF safety limits
    max_file_size_bytes: int = 15 * 1024 * 1024  # 15 MB
    max_pdf_pages: int = 20
    max_image_pixels: int = 40_000_000  # 40 MP decompression-bomb guard
    pdf_render_dpi: int = 200
    max_render_dimension: int = 2400

    # PDF text-layer vs OCR threshold
    min_text_layer_chars: int = 60
    min_text_layer_words: int = 10
    min_text_layer_alnum_ratio: float = 0.45

    # OCR engine settings
    ocr_enabled: bool = True
    ocr_lang: str = "en"
    ocr_device: str = "cpu"  # "cpu" or "gpu"
    ocr_use_doc_orientation: bool = False
    ocr_use_doc_unwarping: bool = False
    ocr_use_textline_orientation: bool = True
    ocr_det_model_name: str | None = "PP-OCRv5_mobile_det"
    ocr_rec_model_name: str | None = "en_PP-OCRv5_mobile_rec"
    ocr_model_cache_dir: str | None = None
    ocr_allowed_langs: tuple[str, ...] = ("en", "hi", "mr", "ta", "te", "bn", "gu", "kn")

    # Optional structured table extraction & conditional fallback (disabled by default)
    enable_ppstructure: bool = False
    enable_vlm_fallback: bool = False
    vlm_fallback_confidence_threshold: float = 0.65

    # Cryptographic PDF signature validation (pyHanko)
    pdf_sig_trust_anchors_dir: str | None = None
    pdf_sig_check_revocation: bool = False

    # Visual comparison settings
    visual_max_dimension: int = 1600
    visual_ssim_threshold: float = 0.85
    visual_diff_min_area_ratio: float = 0.00012  # Catch single-digit edits while ignoring speckles
    visual_diff_max_regions: int = 40


def load_settings() -> Settings:
    return Settings(
        app_name=os.getenv("OCR_APP_NAME", "CertifyVault AI OCR Service").strip(),
        app_version=os.getenv("OCR_APP_VERSION", "1.0.0").strip(),
        environment=os.getenv("OCR_ENVIRONMENT", "development").strip().lower(),
        log_level=os.getenv("OCR_LOG_LEVEL", "INFO").strip().upper(),
        service_token=os.getenv("OCR_SERVICE_TOKEN", "").strip(),
        allow_unauthenticated_dev=_parse_bool(
            os.getenv("OCR_ALLOW_UNAUTHENTICATED_DEV"), False
        ),
        max_file_size_bytes=_parse_int(
            os.getenv("MAX_FILE_SIZE_BYTES"), 15 * 1024 * 1024, minimum=1024
        ),
        max_pdf_pages=_parse_int(os.getenv("MAX_PDF_PAGES"), 20, minimum=1),
        max_image_pixels=_parse_int(
            os.getenv("MAX_IMAGE_PIXELS"), 40_000_000, minimum=100_000
        ),
        pdf_render_dpi=_parse_int(os.getenv("PDF_RENDER_DPI"), 200, minimum=72),
        max_render_dimension=_parse_int(
            os.getenv("MAX_RENDER_DIMENSION"), 2400, minimum=600
        ),
        min_text_layer_chars=_parse_int(
            os.getenv("MIN_TEXT_LAYER_CHARS"), 60, minimum=1
        ),
        min_text_layer_words=_parse_int(
            os.getenv("MIN_TEXT_LAYER_WORDS"), 10, minimum=1
        ),
        min_text_layer_alnum_ratio=_parse_float(
            os.getenv("MIN_TEXT_LAYER_ALNUM_RATIO"), 0.45, minimum=0.05
        ),
        ocr_enabled=_parse_bool(os.getenv("OCR_ENABLED"), True),
        ocr_lang=os.getenv("OCR_LANG", "en").strip() or "en",
        ocr_device=os.getenv("OCR_DEVICE", "cpu").strip().lower() or "cpu",
        ocr_use_doc_orientation=_parse_bool(
            os.getenv("OCR_USE_DOC_ORIENTATION"), False
        ),
        ocr_use_doc_unwarping=_parse_bool(
            os.getenv("OCR_USE_DOC_UNWARPING"), False
        ),
        ocr_use_textline_orientation=_parse_bool(
            os.getenv("OCR_USE_TEXTLINE_ORIENTATION"), True
        ),
        ocr_det_model_name=(
            None
            if os.getenv("OCR_DET_MODEL_NAME", "PP-OCRv5_mobile_det").strip().lower()
            in {"", "none", "default"}
            else os.getenv("OCR_DET_MODEL_NAME", "PP-OCRv5_mobile_det").strip()
        ),
        ocr_rec_model_name=(
            None
            if os.getenv("OCR_REC_MODEL_NAME", "en_PP-OCRv5_mobile_rec").strip().lower()
            in {"", "none", "default"}
            else os.getenv("OCR_REC_MODEL_NAME", "en_PP-OCRv5_mobile_rec").strip()
        ),
        ocr_model_cache_dir=(
            os.getenv("OCR_MODEL_CACHE_DIR", "").strip() or None
        ),
        enable_ppstructure=_parse_bool(os.getenv("ENABLE_PPSTRUCTURE"), False),
        enable_vlm_fallback=_parse_bool(os.getenv("ENABLE_VLM_FALLBACK"), False),
        vlm_fallback_confidence_threshold=_parse_float(
            os.getenv("VLM_FALLBACK_CONFIDENCE_THRESHOLD"), 0.65, minimum=0.1
        ),
        pdf_sig_trust_anchors_dir=(
            os.getenv("PDF_SIG_TRUST_ANCHORS_DIR", "").strip() or None
        ),
        pdf_sig_check_revocation=_parse_bool(
            os.getenv("PDF_SIG_CHECK_REVOCATION"), False
        ),
        visual_max_dimension=_parse_int(
            os.getenv("VISUAL_MAX_DIMENSION"), 1600, minimum=400
        ),
        visual_ssim_threshold=_parse_float(
            os.getenv("VISUAL_SSIM_THRESHOLD"), 0.85, minimum=0.1
        ),
        visual_diff_min_area_ratio=_parse_float(
            os.getenv("VISUAL_DIFF_MIN_AREA_RATIO"), 0.00012, minimum=0.00001
        ),
        visual_diff_max_regions=_parse_int(
            os.getenv("VISUAL_DIFF_MAX_REGIONS"), 40, minimum=1
        ),
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return load_settings()

