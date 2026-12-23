from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Literal

DocumentFormat = Literal["pdf", "png", "jpg", "jpeg"]

ALLOWED_EXTENSIONS: dict[str, DocumentFormat] = {
    ".pdf": "pdf",
    ".png": "png",
    ".jpg": "jpg",
    ".jpeg": "jpeg",
}

ALLOWED_MIME_TYPES: dict[str, set[DocumentFormat]] = {
    "application/pdf": {"pdf"},
    "application/x-pdf": {"pdf"},
    "image/png": {"png"},
    "image/jpeg": {"jpg", "jpeg"},
    "image/jpg": {"jpg", "jpeg"},
    "application/octet-stream": {"pdf", "png", "jpg", "jpeg"},
}

PDF_MAGIC = b"%PDF-"
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
JPEG_MAGIC = b"\xff\xd8\xff"


class FileValidationError(ValueError):
    """Raised when an uploaded document fails security or format checks."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class ValidatedDocument:
    content: bytes
    filename: str
    format: DocumentFormat
    mime_type: str
    size_bytes: int


def detect_format_by_magic(data: bytes) -> DocumentFormat | None:
    if data.startswith(PDF_MAGIC):
        return "pdf"
    if data.startswith(PNG_MAGIC):
        return "png"
    if data.startswith(JPEG_MAGIC):
        return "jpeg"
    return None


def _canonical_mime(fmt: DocumentFormat) -> str:
    if fmt == "pdf":
        return "application/pdf"
    if fmt == "png":
        return "image/png"
    return "image/jpeg"


def _sanitize_filename(filename: str | None, fallback_format: DocumentFormat) -> str:
    raw = os.path.basename((filename or "").strip())
    cleaned = "".join(ch for ch in raw if ch.isalnum() or ch in {".", "-", "_"})
    if not cleaned:
        return f"document.{fallback_format}"
    return cleaned[:160]


def validate_document_bytes(
    content: bytes,
    filename: str | None,
    content_type: str | None,
    max_file_size_bytes: int,
) -> ValidatedDocument:
    """Validate uploaded file bytes, magic signature, MIME type, and size."""
    if not content:
        raise FileValidationError("Uploaded document is empty.", status_code=400)

    if len(content) > max_file_size_bytes:
        limit_mb = max_file_size_bytes / (1024 * 1024)
        raise FileValidationError(
            f"Document exceeds maximum allowed size of {limit_mb:.1f} MB.",
            status_code=413,
        )

    detected = detect_format_by_magic(content)
    if detected is None:
        raise FileValidationError(
            "Unsupported or corrupted file format. Only PDF, PNG, JPG, and JPEG are allowed.",
            status_code=415,
        )

    ext = os.path.splitext((filename or "").strip())[1].lower()
    if ext:
        ext_format = ALLOWED_EXTENSIONS.get(ext)
        if ext_format is None:
            raise FileValidationError(
                f"File extension '{ext}' is not supported. Allowed: .pdf, .png, .jpg, .jpeg.",
                status_code=415,
            )
        # Treat .jpg and .jpeg as equivalent
        if {ext_format, detected} - {"jpg", "jpeg"} and ext_format != detected:
            raise FileValidationError(
                "File content signature does not match its file extension.",
                status_code=400,
            )

    normalized_mime = (content_type or "").split(";", 1)[0].strip().lower()
    if normalized_mime:
        allowed_for_mime = ALLOWED_MIME_TYPES.get(normalized_mime)
        if allowed_for_mime is None:
            raise FileValidationError(
                f"MIME type '{normalized_mime}' is not supported.",
                status_code=415,
            )
        if detected not in allowed_for_mime and not (
            detected == "jpeg" and "jpg" in allowed_for_mime
        ):
            raise FileValidationError(
                "File content signature does not match its declared MIME type.",
                status_code=400,
            )

    # Preserve "jpg" if caller uploaded a .jpg file while keeping canonical JPEG MIME
    reported_format: DocumentFormat = (
        "jpg" if ext == ".jpg" and detected == "jpeg" else detected
    )

    return ValidatedDocument(
        content=content,
        filename=_sanitize_filename(filename, reported_format),
        format=reported_format,
        mime_type=_canonical_mime(reported_format),
        size_bytes=len(content),
    )

