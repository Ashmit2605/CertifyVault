from __future__ import annotations

import logging
import os
import threading
from typing import Any

import numpy as np

from app.core.config import Settings
from app.modules.ocr.schemas import TextBlock

logger = logging.getLogger(__name__)


class OCREngineError(RuntimeError):
    """Raised when the OCR engine cannot be initialized or fails during inference."""


def _poly_from_box(box: Any) -> list[list[float]]:
    if box is None:
        return []
    arr = np.asarray(box, dtype=float)
    if arr.ndim == 1 and arr.size == 4:
        x1, y1, x2, y2 = arr.tolist()
        return [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
    if arr.ndim == 2 and arr.shape[1] == 2:
        return [[round(float(x), 2), round(float(y), 2)] for x, y in arr.tolist()]
    return []


def _parse_paddleocr_output(raw_output: Any) -> list[TextBlock]:
    """Normalize PaddleOCR 3.x (predict) and legacy 2.x (ocr) outputs into TextBlocks."""
    blocks: list[TextBlock] = []
    if raw_output is None:
        return blocks

    # Convert generator/iterable results cleanly
    results = list(raw_output) if not isinstance(raw_output, (list, dict)) else raw_output

    if isinstance(results, dict):
        results = [results]

    for item in results:
        if item is None:
            continue

        # PaddleOCR 3.x dict-like OCRResult (supports .get or .res or dict keys)
        payload = None
        if isinstance(item, dict):
            payload = item
        elif hasattr(item, "json") and isinstance(item.json, dict):
            payload = item.json.get("res", item.json)
        elif hasattr(item, "res") and isinstance(item.res, dict):
            payload = item.res
        elif hasattr(item, "get"):
            payload = item

        if payload is not None and (
            "rec_texts" in payload or "dt_polys" in payload or "rec_polys" in payload
        ):
            rec_texts = payload.get("rec_texts") or []
            rec_scores = payload.get("rec_scores") or []
            polys = payload.get("rec_polys")
            if polys is None or len(polys) == 0:
                polys = payload.get("dt_polys")
            if polys is None or len(polys) == 0:
                polys = payload.get("rec_boxes") or []

            for idx, text in enumerate(rec_texts):
                cleaned = str(text).strip()
                if not cleaned:
                    continue
                score = float(rec_scores[idx]) if idx < len(rec_scores) else 0.0
                score = max(0.0, min(1.0, score))
                poly = _poly_from_box(polys[idx]) if idx < len(polys) else []
                blocks.append(
                    TextBlock(
                        text=cleaned,
                        bbox=poly,
                        confidence=round(score, 4),
                        source="ocr",
                    )
                )
            continue

        # Legacy list-of-lines format: [ [ [x,y]... ], (text, confidence) ]
        if isinstance(item, (list, tuple)):
            for entry in item:
                if (
                    isinstance(entry, (list, tuple))
                    and len(entry) >= 2
                    and isinstance(entry[1], (list, tuple))
                    and len(entry[1]) >= 2
                ):
                    poly = _poly_from_box(entry[0])
                    cleaned = str(entry[1][0]).strip()
                    if not cleaned:
                        continue
                    score = max(0.0, min(1.0, float(entry[1][1])))
                    blocks.append(
                        TextBlock(
                            text=cleaned,
                            bbox=poly,
                            confidence=round(score, 4),
                            source="ocr",
                        )
                    )

    return blocks


def sort_text_blocks_reading_order(blocks: list[TextBlock]) -> list[TextBlock]:
    """Sort blocks top-to-bottom (grouped into lines) then left-to-right."""
    if len(blocks) <= 1:
        return blocks

    def _metrics(block: TextBlock) -> tuple[float, float, float]:
        if not block.bbox:
            return (0.0, 0.0, 10.0)
        ys = [pt[1] for pt in block.bbox]
        xs = [pt[0] for pt in block.bbox]
        cy = (min(ys) + max(ys)) / 2.0
        height = max(1.0, max(ys) - min(ys))
        return (cy, min(xs), height)

    decorated = [(block, *_metrics(block)) for block in blocks]
    heights = sorted(item[3] for item in decorated)
    median_height = heights[len(heights) // 2] if heights else 12.0
    line_tolerance = max(6.0, median_height * 0.6)

    decorated.sort(key=lambda item: item[1])
    lines: list[list[tuple[TextBlock, float, float, float]]] = []
    for item in decorated:
        if not lines or abs(item[1] - lines[-1][0][1]) > line_tolerance:
            lines.append([item])
        else:
            lines[-1].append(item)

    ordered: list[TextBlock] = []
    for line in lines:
        line.sort(key=lambda item: item[2])
        ordered.extend(item[0] for item in line)
    return ordered


class PaddleOCREngine:
    """Thread-safe singleton wrapper around PaddleOCR 3.x."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._engine: Any = None
        self._lock = threading.Lock()
        self._initialized = False
        self._error: str | None = None
        self._paddleocr_version: str | None = None
        self._paddle_version: str | None = None
        self._device: str = settings.ocr_device

    def initialize(self) -> None:
        """Initialize PaddleOCR once during application startup."""
        if self._initialized:
            return
        with self._lock:
            if self._initialized:
                return
            if not self._settings.ocr_enabled:
                self._error = "OCR engine disabled via OCR_ENABLED=false."
                self._initialized = False
                logger.info("PaddleOCR initialization skipped (OCR_ENABLED=false).")
                return

            if self._settings.ocr_model_cache_dir:
                os.environ.setdefault(
                    "PADDLE_PDX_CACHE_HOME", self._settings.ocr_model_cache_dir
                )
            # Avoid slow remote model-hoster checks when cache is already populated
            os.environ.setdefault("DISABLE_MODEL_SOURCE_CHECK", "True")
            # Work around PaddlePaddle 3.3.x OneDNN PIR bug on CPU:
            # ConvertPirAttribute2RuntimeAttribute not support [pir::ArrayAttribute<pir::DoubleAttribute>]
            if self._settings.ocr_device == "cpu":
                os.environ.setdefault("FLAGS_use_mkldnn", "0")
                os.environ.setdefault("PADDLE_DISABLE_MKLDNN", "1")

            try:
                import paddle  # type: ignore[import-untyped]
                import paddleocr  # type: ignore[import-untyped]
                from paddleocr import PaddleOCR  # type: ignore[import-untyped]

                self._paddle_version = getattr(paddle, "__version__", "unknown")
                self._paddleocr_version = getattr(paddleocr, "__version__", "unknown")

                device = self._settings.ocr_device
                if device == "gpu" and not paddle.device.is_compiled_with_cuda():
                    logger.warning(
                        "OCR_DEVICE=gpu requested, but CUDA is unavailable. Falling back to CPU."
                    )
                    device = "cpu"
                self._device = device

                # Build PaddleOCR 3.x kwargs with fallback for minor signature differences
                kwargs: dict[str, Any] = {
                    "lang": self._settings.ocr_lang,
                    "use_doc_orientation_classify": self._settings.ocr_use_doc_orientation,
                    "use_doc_unwarping": self._settings.ocr_use_doc_unwarping,
                    "use_textline_orientation": self._settings.ocr_use_textline_orientation,
                    "device": device,
                }
                if device == "cpu":
                    kwargs["enable_mkldnn"] = False
                if self._settings.ocr_det_model_name:
                    kwargs["text_detection_model_name"] = self._settings.ocr_det_model_name
                if self._settings.ocr_rec_model_name:
                    kwargs["text_recognition_model_name"] = self._settings.ocr_rec_model_name
                try:
                    self._engine = PaddleOCR(**kwargs)
                except TypeError:
                    # Fallback for PaddleOCR 2.x compatible constructor signatures
                    legacy_kwargs: dict[str, Any] = {
                        "lang": self._settings.ocr_lang,
                        "use_angle_cls": self._settings.ocr_use_textline_orientation,
                        "use_gpu": device == "gpu",
                        "show_log": False,
                    }
                    self._engine = PaddleOCR(**legacy_kwargs)

                self._initialized = True
                self._error = None
                logger.info(
                    "PaddleOCR initialized (paddle=%s, paddleocr=%s, lang=%s, device=%s, det=%s, rec=%s).",
                    self._paddle_version,
                    self._paddleocr_version,
                    self._settings.ocr_lang,
                    self._device,
                    self._settings.ocr_det_model_name or "default",
                    self._settings.ocr_rec_model_name or "default",
                )
            except Exception as exc:  # pragma: no cover - runtime env dependent
                self._engine = None
                self._initialized = False
                self._error = f"{type(exc).__name__}: {exc}"
                logger.error("Failed to initialize PaddleOCR engine: %s", self._error)

    @property
    def is_ready(self) -> bool:
        return self._initialized and self._engine is not None

    def status(self) -> dict[str, Any]:
        return {
            "enabled": self._settings.ocr_enabled,
            "initialized": self._initialized,
            "model_available": self.is_ready,
            "provider": "paddleocr",
            "paddle_version": self._paddle_version,
            "paddleocr_version": self._paddleocr_version,
            "language": self._settings.ocr_lang,
            "device": self._device,
            "det_model": self._settings.ocr_det_model_name or "default",
            "rec_model": self._settings.ocr_rec_model_name or "default",
            "error": self._error,
        }

    def recognize(self, image_bgr: np.ndarray) -> list[TextBlock]:
        """Run OCR on an OpenCV BGR image array without reloading models."""
        if not self.is_ready:
            raise OCREngineError(
                self._error or "OCR engine is not initialized."
            )

        with self._lock:
            if hasattr(self._engine, "predict"):
                raw_output = self._engine.predict(image_bgr)
            else:
                raw_output = self._engine.ocr(image_bgr, cls=True)

        blocks = _parse_paddleocr_output(raw_output)
        return sort_text_blocks_reading_order(blocks)

