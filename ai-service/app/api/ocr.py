from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status

from app.core.config import Settings
from app.core.security import verify_service_token
from app.modules.ocr.engine import OCREngineError
from app.modules.ocr.schemas import OCRAnalysisResponse
from app.services.ocr_service import OCRService
from app.utils.file_validation import FileValidationError, validate_document_bytes

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/ocr",
    tags=["ocr"],
    dependencies=[Depends(verify_service_token)],
)


@router.post("/analyze", response_model=OCRAnalysisResponse)
async def analyze_document(
    request: Request,
    file: UploadFile = File(...),
    lang: str | None = Form(default=None),
    skip_forensics: bool = Form(default=False),
    reference_signature: UploadFile | None = File(default=None),
    reference_stamp: UploadFile | None = File(default=None),
) -> OCRAnalysisResponse:
    settings: Settings = request.app.state.settings
    ocr_service: OCRService = request.app.state.ocr_service

    # Read up to limit + 1 bytes to reject oversized uploads safely without buffering unbounded data
    content = await file.read(settings.max_file_size_bytes + 1)
    ref_sig_bytes = (
        await reference_signature.read(5 * 1024 * 1024)
        if reference_signature is not None
        else None
    )
    ref_stamp_bytes = (
        await reference_stamp.read(5 * 1024 * 1024)
        if reference_stamp is not None
        else None
    )
    try:
        validated = validate_document_bytes(
            content=content,
            filename=file.filename,
            content_type=file.content_type,
            max_file_size_bytes=settings.max_file_size_bytes,
        )
        return ocr_service.analyze_document(
            validated,
            lang_hint=lang,
            skip_forensics=skip_forensics,
            reference_signature_bytes=ref_sig_bytes,
            reference_stamp_bytes=ref_stamp_bytes,
        )
    except FileValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except OCREngineError as exc:
        logger.error("OCR engine unavailable or failed: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unexpected OCR analysis error: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Document OCR processing failed.",
        ) from exc
    finally:
        await file.close()
        if reference_signature is not None:
            await reference_signature.close()
        if reference_stamp is not None:
            await reference_stamp.close()

