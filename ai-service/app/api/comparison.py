from __future__ import annotations

import json
import logging

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from pydantic import BaseModel, ValidationError

from app.core.config import Settings
from app.core.security import verify_service_token
from app.modules.comparison.schemas import ComparisonResponse, VisualAnalysisResult
from app.modules.comparison.template_comparison import (
    TemplateComparisonResult,
    compare_layout_against_template,
)
from app.modules.ocr.schemas import AcademicExtraction
from app.services.comparison_service import ComparisonService
from app.utils.file_validation import FileValidationError, validate_document_bytes

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/comparison",
    tags=["comparison"],
    dependencies=[Depends(verify_service_token)],
)


class FieldComparisonRequest(BaseModel):
    uploaded_extraction: AcademicExtraction
    original_extraction: AcademicExtraction


class TemplateComparisonRequest(BaseModel):
    template_layout: dict | None = None
    uploaded_pages: list[dict] = []


@router.post("/template", response_model=TemplateComparisonResult)
def compare_template(payload: TemplateComparisonRequest) -> TemplateComparisonResult:
    return compare_layout_against_template(
        template_layout=payload.template_layout,
        uploaded_pages=payload.uploaded_pages,
    )


@router.post("/fields", response_model=ComparisonResponse)
def compare_fields(
    request: Request,
    payload: FieldComparisonRequest,
) -> ComparisonResponse:
    comparison_service: ComparisonService = request.app.state.comparison_service
    return comparison_service.compare_fields_only(
        uploaded_extraction=payload.uploaded_extraction,
        original_extraction=payload.original_extraction,
    )


@router.post("/visual", response_model=VisualAnalysisResult)
async def compare_visual(
    request: Request,
    uploaded_file: UploadFile = File(...),
    original_file: UploadFile = File(...),
    include_diff_map: bool = Form(default=False),
) -> VisualAnalysisResult:
    settings: Settings = request.app.state.settings
    comparison_service: ComparisonService = request.app.state.comparison_service
    try:
        uploaded_bytes = await uploaded_file.read(settings.max_file_size_bytes + 1)
        original_bytes = await original_file.read(settings.max_file_size_bytes + 1)
        uploaded_doc = validate_document_bytes(
            content=uploaded_bytes,
            filename=uploaded_file.filename,
            content_type=uploaded_file.content_type,
            max_file_size_bytes=settings.max_file_size_bytes,
        )
        original_doc = validate_document_bytes(
            content=original_bytes,
            filename=original_file.filename,
            content_type=original_file.content_type,
            max_file_size_bytes=settings.max_file_size_bytes,
        )
        return comparison_service.compare_visual_only(
            uploaded_doc=uploaded_doc,
            original_doc=original_doc,
            include_diff_map=include_diff_map,
        )
    except FileValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unexpected visual comparison error: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Visual comparison failed.",
        ) from exc
    finally:
        await uploaded_file.close()
        await original_file.close()


@router.post("/compare", response_model=ComparisonResponse)
async def compare_documents(
    request: Request,
    uploaded_extraction: str = Form(...),
    original_extraction: str = Form(...),
    uploaded_file: UploadFile | None = File(default=None),
    original_file: UploadFile | None = File(default=None),
    include_diff_map: bool = Form(default=False),
) -> ComparisonResponse:
    """Compare structured extractions and (when both files are attached) run visual comparison."""
    settings: Settings = request.app.state.settings
    comparison_service: ComparisonService = request.app.state.comparison_service
    try:
        try:
            up_ext = AcademicExtraction.model_validate(json.loads(uploaded_extraction))
            or_ext = AcademicExtraction.model_validate(json.loads(original_extraction))
        except (json.JSONDecodeError, ValidationError) as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Extraction JSON payloads are invalid.",
            ) from exc

        up_doc = None
        or_doc = None
        if uploaded_file is not None and original_file is not None:
            up_bytes = await uploaded_file.read(settings.max_file_size_bytes + 1)
            or_bytes = await original_file.read(settings.max_file_size_bytes + 1)
            up_doc = validate_document_bytes(
                content=up_bytes,
                filename=uploaded_file.filename,
                content_type=uploaded_file.content_type,
                max_file_size_bytes=settings.max_file_size_bytes,
            )
            or_doc = validate_document_bytes(
                content=or_bytes,
                filename=original_file.filename,
                content_type=original_file.content_type,
                max_file_size_bytes=settings.max_file_size_bytes,
            )

        return comparison_service.compare_documents(
            uploaded_extraction=up_ext,
            original_extraction=or_ext,
            uploaded_doc=up_doc,
            original_doc=or_doc,
            include_diff_map=include_diff_map,
        )
    except FileValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unexpected document comparison error: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Document comparison failed.",
        ) from exc
    finally:
        if uploaded_file is not None:
            await uploaded_file.close()
        if original_file is not None:
            await original_file.close()

