from __future__ import annotations

import logging
from typing import Any

from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)


class LayoutDeviation(BaseModel):
    field_name: str
    field_type: str
    reason: str
    severity: str  # "low" | "medium" | "high"


class TemplateComparisonResult(BaseModel):
    status: str  # "MATCH" | "DEVIATIONS_FOUND" | "NOT_AVAILABLE"
    template_page_width: float | None = None
    template_page_height: float | None = None
    uploaded_page_width: float | None = None
    uploaded_page_height: float | None = None
    dimension_match: bool | None = None
    deviations: list[LayoutDeviation] = Field(default_factory=list)
    summary: str


def compare_layout_against_template(
    template_layout: dict[str, Any] | None,
    uploaded_pages: list[dict[str, Any]],
) -> TemplateComparisonResult:
    """Compare uploaded document geometry against a trusted documentTemplate/templateVersion layout."""
    if not template_layout or not uploaded_pages:
        return TemplateComparisonResult(
            status="NOT_AVAILABLE",
            summary="No trusted institutional template layout or page geometry available for comparison.",
        )

    doc_meta = template_layout.get("document") or {}
    pdfme = template_layout.get("pdfmeTemplate") or {}
    base_pdf = pdfme.get("basePdf") if isinstance(pdfme, dict) else None

    expected_w = doc_meta.get("width")
    expected_h = doc_meta.get("height")
    if (expected_w is None or expected_h is None) and isinstance(base_pdf, dict):
        expected_w = expected_w or base_pdf.get("width")
        expected_h = expected_h or base_pdf.get("height")

    first_page = uploaded_pages[0]
    actual_w = float(first_page.get("width") or 0)
    actual_h = float(first_page.get("height") or 0)

    deviations: list[LayoutDeviation] = []
    dimension_match: bool | None = None

    if expected_w and expected_h and actual_w > 0 and actual_h > 0:
        expected_ratio = float(expected_w) / max(1.0, float(expected_h))
        actual_ratio = actual_w / max(1.0, actual_h)
        ratio_diff = abs(expected_ratio - actual_ratio) / max(0.01, expected_ratio)
        if ratio_diff > 0.08:
            dimension_match = False
            deviations.append(
                LayoutDeviation(
                    field_name="page_geometry",
                    field_type="page",
                    reason=(
                        f"Page aspect ratio ({actual_ratio:.2f}) deviates significantly from "
                        f"trusted template ({expected_ratio:.2f})."
                    ),
                    severity="medium",
                )
            )
        else:
            dimension_match = True

    # Compare expected page count when template defines multiple schema pages
    schemas = pdfme.get("schemas") if isinstance(pdfme, dict) else None
    if isinstance(schemas, list) and len(schemas) > 0:
        if len(uploaded_pages) != len(schemas):
            deviations.append(
                LayoutDeviation(
                    field_name="page_count",
                    field_type="document",
                    reason=(
                        f"Uploaded document has {len(uploaded_pages)} page(s), "
                        f"while trusted template expects {len(schemas)} page(s)."
                    ),
                    severity="medium",
                )
            )

        # Verify that sensitive template text zones actually contain text blocks on the page
        page1_blocks = first_page.get("blocks") or []
        if page1_blocks and actual_w > 0 and actual_h > 0 and isinstance(schemas[0], list):
            for schema in schemas[0]:
                if not isinstance(schema, dict):
                    continue
                stype = str(schema.get("type") or "")
                sname = str(schema.get("name") or "")
                if stype not in {"text", "date"}:
                    continue
                if not any(k in sname.lower() for k in ("name", "cgpa", "grade", "prn", "roll", "date", "course")):
                    continue
                pos = schema.get("position") or {}
                if not isinstance(pos, dict) or not expected_w or not expected_h:
                    continue
                sx = float(pos.get("x", 0)) / float(expected_w)
                sy = float(pos.get("y", 0)) / float(expected_h)
                sw = float(schema.get("width", 50)) / float(expected_w)
                sh = float(schema.get("height", 20)) / float(expected_h)
                # Check if any OCR/text-layer block overlaps this sensitive normalized box
                overlaps = False
                for block in page1_blocks:
                    bbox = block.get("bbox") or []
                    if len(bbox) < 4:
                        continue
                    xs = [pt[0] / actual_w for pt in bbox]
                    ys = [pt[1] / actual_h for pt in bbox]
                    cx, cy = sum(xs) / len(xs), sum(ys) / len(ys)
                    if (sx - 0.06) <= cx <= (sx + sw + 0.06) and (sy - 0.06) <= cy <= (sy + sh + 0.06):
                        overlaps = True
                        break
                if not overlaps:
                    deviations.append(
                        LayoutDeviation(
                            field_name=sname,
                            field_type=stype,
                            reason=f"Expected text content missing or shifted outside template zone for '{sname}'.",
                            severity="low",
                        )
                    )

    if not deviations:
        return TemplateComparisonResult(
            status="MATCH",
            template_page_width=float(expected_w) if expected_w else None,
            template_page_height=float(expected_h) if expected_h else None,
            uploaded_page_width=actual_w or None,
            uploaded_page_height=actual_h or None,
            dimension_match=dimension_match,
            deviations=[],
            summary="Uploaded document geometry aligns with the trusted institutional template.",
        )

    return TemplateComparisonResult(
        status="DEVIATIONS_FOUND",
        template_page_width=float(expected_w) if expected_w else None,
        template_page_height=float(expected_h) if expected_h else None,
        uploaded_page_width=actual_w or None,
        uploaded_page_height=actual_h or None,
        dimension_match=dimension_match,
        deviations=deviations[:20],
        summary=f"Detected {len(deviations)} layout deviation(s) relative to the trusted template.",
    )

