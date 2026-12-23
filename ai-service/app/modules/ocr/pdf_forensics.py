from __future__ import annotations

import base64
import io
import logging
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np
import pymupdf as fitz
from PIL import Image, ImageChops

from app.core.config import Settings
from app.modules.ocr.pdf_signature_validator import validate_pdf_digital_signatures
from app.modules.ocr.schemas import (
    DocumentForensics,
    ELAAnomalyRegion,
    FontAnalysisResult,
    FontSpanAnomaly,
    PdfMetadataInfo,
)

logger = logging.getLogger(__name__)

# Software signatures commonly associated with post-issuance PDF editing
_SUSPICIOUS_PRODUCER_KEYWORDS = (
    "photoshop",
    "illustrator",
    "gimp",
    "canva",
    "sejda",
    "smallpdf",
    "ilovepdf",
    "pdfescape",
    "inkscape",
    "coreldraw",
    "affinity",
    "pixlr",
    "paint.net",
    "foxit phantompdf",
    "foxit pdf editor",
    "nitro pro",
    "soda pdf",
    "pdffiller",
    "wps pdf",
    "libreoffice draw",
)

_OVERLAY_ANNOT_TYPES = {
    "FreeText",
    "Stamp",
    "Redact",
    "Square",
    "Circle",
    "Polygon",
    "Ink",
}

_SENSITIVE_SPAN_RE = re.compile(
    r"\b(?:name|prn|roll|reg|cgpa|sgpa|gpa|marks|total|grade|percent|date|issue|result|pass|fail)\b|\d+\.\d+",
    re.IGNORECASE,
)

_PDF_DATE_RE = re.compile(
    r"D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?"
)


def _parse_pdf_date(raw: str | None) -> datetime | None:
    if not raw:
        return None
    match = _PDF_DATE_RE.search(raw)
    if not match:
        return None
    parts = [
        int(match.group(i)) if match.group(i) else default
        for i, default in [(1, 1970), (2, 1), (3, 1), (4, 0), (5, 0), (6, 0)]
    ]
    try:
        return datetime(*parts, tzinfo=timezone.utc)
    except ValueError:
        return None


def compute_spatial_ela(
    image_bytes: bytes,
    source: str = "uploaded_image",
    page_number: int = 1,
    quality: int = 90,
    max_preview_dim: int = 960,
    include_heatmap: bool = True,
) -> tuple[float | None, float | None, bool, str | None, list[ELAAnomalyRegion]]:
    """Generate spatial Error Level Analysis (ELA) heatmap and top anomaly regions."""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            rgb = img.convert("RGB")
            buf = io.BytesIO()
            rgb.save(buf, format="JPEG", quality=quality)
            buf.seek(0)
            with Image.open(buf) as resaved:
                diff = ImageChops.difference(rgb, resaved)
                arr = np.asarray(diff, dtype=np.float32)
    except Exception as exc:
        logger.warning("Spatial ELA computation failed: %s", type(exc).__name__)
        return None, None, False, None, []

    ela_mean = round(float(arr.mean()), 3)
    ela_max = round(float(arr.max()), 3)
    gray_err = arr.mean(axis=2)  # per-pixel mean RGB error [0..255]
    std_val = float(gray_err.std())
    h, w = gray_err.shape[:2]

    threshold = max(12.0, float(gray_err.mean() + 3.0 * std_val))
    mask = (gray_err >= threshold).astype(np.uint8) * 255
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (7, 7))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)))

    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    page_area = float(max(1, h * w))
    regions: list[ELAAnomalyRegion] = []
    for cnt in contours:
        x, y, bw, bh = cv2.boundingRect(cnt)
        if float(bw * bh) < page_area * 0.0005:
            continue
        roi = gray_err[y : y + bh, x : x + bw]
        rmean = float(roi.mean())
        rmax = float(roi.max())
        severity = "high" if rmean >= 35.0 else ("medium" if rmean >= 22.0 else "low")
        regions.append(
            ELAAnomalyRegion(
                source="pdf_embedded_image" if source == "pdf_embedded_image" else "uploaded_image",
                page_number=page_number,
                bbox=[int(x), int(y), int(bw), int(bh)],
                normalized_bbox=[
                    round(x / w, 4),
                    round(y / h, 4),
                    round(bw / w, 4),
                    round(bh / h, 4),
                ],
                mean_error=round(rmean, 3),
                max_error=round(rmax, 3),
                severity=severity,
            )
        )
    regions.sort(key=lambda r: r.mean_error, reverse=True)
    regions = regions[:12]

    ela_anomaly = (
        (ela_mean > 0.5 and (std_val / max(ela_mean, 1e-3)) > 2.6)
        or any(r.severity == "high" for r in regions)
    )

    heatmap_b64: str | None = None
    if include_heatmap and h > 0 and w > 0:
        scaled = np.clip(gray_err * 12.0, 0, 255).astype(np.uint8)
        heat = cv2.applyColorMap(scaled, cv2.COLORMAP_JET)
        for region in regions:
            x, y, bw, bh = region.bbox
            cv2.rectangle(heat, (x, y), (x + bw, y + bh), (255, 255, 255), 2)
        if max(h, w) > max_preview_dim:
            scale = max_preview_dim / float(max(h, w))
            heat = cv2.resize(
                heat,
                (max(1, int(w * scale)), max(1, int(h * scale))),
                interpolation=cv2.INTER_AREA,
            )
        ok, enc = cv2.imencode(".png", heat)
        if ok:
            heatmap_b64 = base64.b64encode(enc.tobytes()).decode("ascii")

    return ela_mean, ela_max, ela_anomaly, heatmap_b64, regions


def analyze_pdf_fonts_and_spans(doc: fitz.Document, max_pages: int = 10) -> FontAnalysisResult:
    """Inspect PyMuPDF text spans for font family, size, embedding, and baseline anomalies."""
    font_counter: Counter[str] = Counter()
    size_counter: Counter[float] = Counter()
    non_embedded_fonts = 0
    anomalies: list[FontSpanAnomaly] = []
    notes: list[str] = []
    total_spans = 0

    try:
        for page_idx in range(min(doc.page_count, max_pages)):
            page = doc[page_idx]
            page_num = page_idx + 1
            for font_info in page.get_fonts(full=True):
                if len(font_info) >= 2 and str(font_info[1]).lower() in {"n/a", ""}:
                    non_embedded_fonts += 1

            page_dict = page.get_text("dict")
            for block in page_dict.get("blocks", []):
                if block.get("type") != 0:
                    continue
                for line in block.get("lines", []):
                    spans = line.get("spans", [])
                    if not spans:
                        continue
                    baselines = [
                        round(float(s.get("origin", [0, 0])[1]), 1)
                        for s in spans
                        if s.get("text", "").strip()
                    ]
                    line_fonts = {
                        str(s.get("font", "")).strip()
                        for s in spans
                        if s.get("text", "").strip()
                    }
                    line_sizes = [
                        round(float(s.get("size", 0)), 1)
                        for s in spans
                        if s.get("text", "").strip()
                    ]
                    line_text = "".join(str(s.get("text", "")) for s in spans).strip()
                    sensitive = bool(_SENSITIVE_SPAN_RE.search(line_text))

                    for span in spans:
                        stext = str(span.get("text", "")).strip()
                        if not stext:
                            continue
                        total_spans += 1
                        fname = str(span.get("font", "unknown")).strip()
                        fsize = round(float(span.get("size", 0)), 1)
                        font_counter[fname] += len(stext)
                        size_counter[fsize] += len(stext)

                    if sensitive and len(spans) > 1:
                        if len(baselines) > 1 and (max(baselines) - min(baselines)) > 2.2:
                            anomalies.append(
                                FontSpanAnomaly(
                                    page_number=page_num,
                                    text_sample=line_text[:90],
                                    font_name=str(spans[0].get("font", "unknown")),
                                    font_size=round(float(spans[0].get("size", 0)), 1),
                                    baseline_y=baselines[0],
                                    reason=f"Baseline shift of {max(baselines) - min(baselines):.1f}pt within a sensitive text line.",
                                    sensitive_field=True,
                                )
                            )
                        if len(line_sizes) > 1 and (max(line_sizes) - min(line_sizes)) >= 1.8:
                            anomalies.append(
                                FontSpanAnomaly(
                                    page_number=page_num,
                                    text_sample=line_text[:90],
                                    font_name=str(spans[0].get("font", "unknown")),
                                    font_size=max(line_sizes),
                                    baseline_y=baselines[0] if baselines else 0.0,
                                    reason=f"Mixed font sizes ({min(line_sizes)}pt vs {max(line_sizes)}pt) within a sensitive line.",
                                    sensitive_field=True,
                                )
                            )
                        if len(line_fonts) >= 3:
                            anomalies.append(
                                FontSpanAnomaly(
                                    page_number=page_num,
                                    text_sample=line_text[:90],
                                    font_name=", ".join(sorted(line_fonts)[:3]),
                                    font_size=line_sizes[0] if line_sizes else 0.0,
                                    baseline_y=baselines[0] if baselines else 0.0,
                                    reason=f"Multiple distinct font families ({len(line_fonts)}) inside a single sensitive line.",
                                    sensitive_field=True,
                                )
                            )
    except Exception as exc:
        logger.warning("Font/span forensic inspection failed: %s", type(exc).__name__)
        return FontAnalysisResult(analyzed=False, notes=["Could not inspect PDF font spans."])

    if total_spans == 0:
        return FontAnalysisResult(
            analyzed=False,
            non_embedded_font_count=non_embedded_fonts,
            notes=["PDF has no embedded text spans (scanned or image-only document)."],
        )

    dominant_font = font_counter.most_common(1)[0][0] if font_counter else None
    dominant_size = size_counter.most_common(1)[0][0] if size_counter else None
    if len(font_counter) > 6:
        notes.append(
            f"PDF uses {len(font_counter)} distinct font families; legitimate certificates rarely require many fonts."
        )
    if non_embedded_fonts > 0:
        notes.append(f"{non_embedded_fonts} font resource(s) are not embedded inside the PDF.")

    return FontAnalysisResult(
        analyzed=True,
        unique_fonts=sorted(font_counter.keys())[:25],
        dominant_font=dominant_font,
        dominant_font_size=dominant_size,
        non_embedded_font_count=non_embedded_fonts,
        anomalies=anomalies[:20],
        notes=notes,
    )


def analyze_pdf_forensics(
    pdf_bytes: bytes,
    pdf_path: Path,
    settings: Settings,
) -> DocumentForensics:
    """Inspect PDF metadata, pyHanko digital signatures, fonts/spans, EOF markers, annotations, and embedded-image ELA."""
    flags: list[str] = []
    eof_count = len(re.findall(rb"%%EOF\b", pdf_bytes))
    has_incremental = eof_count > 1

    # Cryptographic PDF signature validation via pyHanko
    signatures, overall_sig_status, sig_notes = validate_pdf_digital_signatures(
        pdf_bytes, settings
    )

    metadata_info = PdfMetadataInfo()
    annotation_count = 0
    overlay_annotation_count = 0
    embedded_font_count = 0
    embedded_image_count = 0
    suspicious_producer: str | None = None
    modified_after_creation = False
    font_analysis: FontAnalysisResult | None = None

    ela_mean: float | None = None
    ela_max: float | None = None
    ela_anomaly = False
    ela_heatmap_b64: str | None = None
    ela_regions: list[ELAAnomalyRegion] = []

    try:
        doc = fitz.open(str(pdf_path))
        try:
            meta = doc.metadata or {}
            metadata_info = PdfMetadataInfo(
                producer=(meta.get("producer") or "").strip() or None,
                creator=(meta.get("creator") or "").strip() or None,
                author=(meta.get("author") or "").strip() or None,
                title=(meta.get("title") or "").strip() or None,
                creation_date=(meta.get("creationDate") or "").strip() or None,
                modification_date=(meta.get("modDate") or "").strip() or None,
            )

            combined_sw = " ".join(
                filter(None, [metadata_info.producer, metadata_info.creator])
            ).lower()
            for keyword in _SUSPICIOUS_PRODUCER_KEYWORDS:
                if keyword in combined_sw:
                    suspicious_producer = keyword
                    flags.append(
                        f"PDF metadata references editing software ('{keyword}')."
                    )
                    break

            created_dt = _parse_pdf_date(metadata_info.creation_date)
            modified_dt = _parse_pdf_date(metadata_info.modification_date)
            if created_dt and modified_dt and (modified_dt - created_dt).total_seconds() > 600:
                modified_after_creation = True
                flags.append(
                    "PDF modification timestamp is significantly later than its creation timestamp."
                )

            font_analysis = analyze_pdf_fonts_and_spans(doc, max_pages=settings.max_pdf_pages)
            if font_analysis.anomalies:
                flags.append(
                    f"Detected {len(font_analysis.anomalies)} font/baseline span anomaly(ies) in sensitive text lines."
                )

            seen_fonts: set[str] = set()
            seen_xrefs: set[int] = set()
            for page_idx in range(min(doc.page_count, settings.max_pdf_pages)):
                page = doc[page_idx]
                for font in page.get_fonts(full=False):
                    if len(font) >= 4 and font[3]:
                        seen_fonts.add(str(font[3]))
                imgs = page.get_images(full=False)
                embedded_image_count += len(imgs)

                for img_info in imgs:
                    if len(seen_xrefs) >= 3:
                        break
                    xref = img_info[0]
                    if xref in seen_xrefs:
                        continue
                    seen_xrefs.add(xref)
                    try:
                        extracted = doc.extract_image(xref)
                        img_bytes = extracted.get("image")
                        w = int(extracted.get("width") or 0)
                        h = int(extracted.get("height") or 0)
                        if not img_bytes or w < 200 or h < 200:
                            continue
                        em, ex, ea, hm, regs = compute_spatial_ela(
                            img_bytes,
                            source="pdf_embedded_image",
                            page_number=page_idx + 1,
                            include_heatmap=(ela_heatmap_b64 is None),
                        )
                        if em is not None:
                            ela_mean = max(ela_mean or 0.0, em)
                            ela_max = max(ela_max or 0.0, ex or 0.0)
                            ela_anomaly = ela_anomaly or ea
                            ela_regions.extend(regs)
                            if ela_heatmap_b64 is None and hm:
                                ela_heatmap_b64 = hm
                    except Exception:
                        continue

                annots = list(page.annots() or [])
                annotation_count += len(annots)
                for annot in annots:
                    annot_type = annot.type[1] if annot.type and len(annot.type) > 1 else ""
                    if annot_type in _OVERLAY_ANNOT_TYPES:
                        overlay_annotation_count += 1
            embedded_font_count = len(seen_fonts)
        finally:
            doc.close()
    except Exception as exc:
        logger.warning("PDF forensic metadata inspection failed: %s", type(exc).__name__)
        flags.append("Could not inspect full PDF metadata structure.")

    if has_incremental:
        flags.append(
            f"PDF contains {eof_count} %%EOF markers (indicates incremental updates/edits after initial save)."
        )
    if overlay_annotation_count > 0:
        flags.append(
            f"PDF contains {overlay_annotation_count} overlay annotation(s) (free text, stamp, shape, or redaction)."
        )
    if ela_anomaly:
        flags.append(
            "Embedded PDF image exhibits uneven JPEG error levels (ELA indicator for manual review)."
        )
    if overall_sig_status in {"INVALID", "EXPIRED_OR_REVOKED", "UNTRUSTED"}:
        flags.extend(sig_notes)

    return DocumentForensics(
        document_kind="pdf",
        metadata=metadata_info,
        suspicious_producer_detected=suspicious_producer is not None,
        suspicious_producer_match=suspicious_producer,
        modified_after_creation=modified_after_creation,
        eof_marker_count=eof_count,
        has_incremental_updates=has_incremental,
        annotation_count=annotation_count,
        overlay_annotation_count=overlay_annotation_count,
        embedded_font_count=embedded_font_count,
        embedded_image_count=embedded_image_count,
        digital_signatures_present=len(signatures) > 0,
        digital_signature_overall_status=overall_sig_status,
        digital_signatures=signatures,
        ela_mean_error=ela_mean,
        ela_max_error=ela_max,
        ela_anomaly_detected=ela_anomaly,
        ela_heatmap_base64=ela_heatmap_b64,
        ela_regions=ela_regions[:12],
        font_analysis=font_analysis,
        flags=flags,
    )


def analyze_image_forensics(image_bytes: bytes) -> DocumentForensics:
    """Compute spatial Error Level Analysis (ELA) heatmap & anomaly regions for images."""
    flags: list[str] = []
    ela_mean, ela_max, ela_anomaly, heatmap_b64, regions = compute_spatial_ela(
        image_bytes, source="uploaded_image", page_number=1, include_heatmap=True
    )
    if ela_anomaly:
        flags.append(
            "Image shows uneven JPEG re-compression error levels (ELA indicator for manual review)."
        )
    return DocumentForensics(
        document_kind="image",
        digital_signature_overall_status="UNSIGNED",
        ela_mean_error=ela_mean,
        ela_max_error=ela_max,
        ela_anomaly_detected=ela_anomaly,
        ela_heatmap_base64=heatmap_b64,
        ela_regions=regions,
        flags=flags,
    )
