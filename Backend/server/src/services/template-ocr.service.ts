import {
  analyzeDocumentWithOcr,
  OcrServiceError,
  type AcademicExtraction,
  type OcrAnalysisResponse,
} from "./ocr.service.js";

const MAX_TEMPLATE_PDF_SIZE = 10 * 1024 * 1024;

export interface TemplateOcrNormalizedBbox {
  /** Normalized left coordinate in [0, 1] relative to page width. */
  x: number;
  /** Normalized top coordinate in [0, 1] relative to page height. */
  y: number;
  /** Normalized box width in (0, 1] relative to page width. */
  width: number;
  /** Normalized box height in (0, 1] relative to page height. */
  height: number;
}

export interface TemplateOcrField {
  name: string;
  text: string;
  pageIndex: number;
  pageNumber: number;
  normalizedBbox: TemplateOcrNormalizedBbox;
  confidence: number;
  source: "text_layer" | "ocr";
  matchedAcademicField: string | null;
  fontName: string | null;
  fontSize: number | null;
  fontWeight: "normal" | "bold" | null;
  fontStyle: "normal" | "italic" | null;
  fontColor: string | null;
}

export interface TemplateOcrPageSummary {
  pageNumber: number;
  width: number;
  height: number;
  extractionMethod: "text_layer" | "ocr" | "hybrid";
  blockCount: number;
  averageConfidence: number | null;
}

export interface TemplateOcrExtractionResult {
  pageCount: number;
  pages: TemplateOcrPageSummary[];
  fields: TemplateOcrField[];
  warnings: string[];
  processingMs: number;
  extractor: string;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizeForMatch(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function slugifyFieldName(text: string, fallback: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 36)
    .replace(/_+$/g, "");
  return cleaned.length >= 2 ? cleaned : fallback;
}

const ACADEMIC_FIELD_KEYS: Array<keyof Omit<AcademicExtraction, "subjects">> = [
  "student_name",
  "prn",
  "institution_name",
  "university_name",
  "course",
  "department",
  "semester",
  "examination_name",
  "academic_year",
  "issue_date",
  "certificate_number",
  "certificate_id",
  "certificate_type",
  "total_marks",
  "max_total_marks",
  "percentage",
  "sgpa",
  "cgpa",
  "result_status",
  "authorized_signatory",
];

function buildAcademicValueMatchers(extraction: AcademicExtraction) {
  const exactMap = new Map<string, string>();
  for (const key of ACADEMIC_FIELD_KEYS) {
    const field = extraction[key];
    if (!field || field.value === null || field.value === undefined) continue;
    const raw = String(field.value).trim();
    if (raw.length < 2) continue;
    const norm = normalizeForMatch(raw);
    if (!exactMap.has(norm)) {
      exactMap.set(norm, key);
    }
  }
  return exactMap;
}

function matchAcademicField(
  text: string,
  exactMap: Map<string, string>,
): string | null {
  const norm = normalizeForMatch(text);
  const direct = exactMap.get(norm);
  if (direct) return direct;
  // Also match simple "Label: Value" lines when the value part matches closely.
  const colonIdx = text.indexOf(":");
  if (colonIdx > 0 && colonIdx < text.length - 1) {
    const afterColon = normalizeForMatch(text.slice(colonIdx + 1));
    if (afterColon.length >= 2) {
      const valMatch = exactMap.get(afterColon);
      if (valMatch) return valMatch;
    }
  }
  return null;
}

function computeNormalizedBbox(
  bbox: number[][],
  pageWidth: number,
  pageHeight: number,
): TemplateOcrNormalizedBbox | null {
  if (!Array.isArray(bbox) || bbox.length < 2 || pageWidth <= 0 || pageHeight <= 0) {
    return null;
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const point of bbox) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const px = Number(point[0]);
    const py = Number(point[1]);
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || maxX <= minX || maxY <= minY) {
    return null;
  }
  const x = clamp01(minX / pageWidth);
  const y = clamp01(minY / pageHeight);
  const right = clamp01(maxX / pageWidth);
  const bottom = clamp01(maxY / pageHeight);
  const width = Math.max(0.01, right - x);
  const height = Math.max(0.008, bottom - y);
  return {
    x: Number(x.toFixed(6)),
    y: Number(y.toFixed(6)),
    width: Number(Math.min(width, 1 - x).toFixed(6)),
    height: Number(Math.min(height, 1 - y).toFixed(6)),
  };
}

export function mapOcrResultToTemplateFields(
  ocr: OcrAnalysisResponse,
): TemplateOcrExtractionResult {
  const exactMap = buildAcademicValueMatchers(ocr.extraction);
  const usedNames = new Set<string>(["verification_qr"]);
  const uniqueName = (rawName: string) => {
    const base = rawName.trim().slice(0, 255) || "field";
    let candidate = base;
    let suffix = 2;
    while (usedNames.has(candidate)) {
      const suffixText = `_${suffix}`;
      candidate = `${base.slice(0, 255 - suffixText.length)}${suffixText}`;
      suffix += 1;
    }
    usedNames.add(candidate);
    return candidate;
  };

  const fields: TemplateOcrField[] = [];
  const pages: TemplateOcrPageSummary[] = [];
  let sequence = 1;

  for (const page of ocr.pages) {
    const pageIndex = Math.max(0, page.page_number - 1);
    let pageBlockCount = 0;

    for (const block of page.blocks) {
      const text = block.text?.trim();
      if (!text) continue;
      const normalizedBbox = computeNormalizedBbox(block.bbox, page.width, page.height);
      if (!normalizedBbox) continue;

      const matchedKey = matchAcademicField(text, exactMap);
      const baseName = matchedKey ?? slugifyFieldName(text, `field_p${page.page_number}_${sequence}`);
      const name = uniqueName(baseName);
      sequence += 1;
      pageBlockCount += 1;

      fields.push({
        name,
        text,
        pageIndex,
        pageNumber: page.page_number,
        normalizedBbox,
        confidence: Number.isFinite(block.confidence) ? block.confidence : 0,
        source: block.source === "text_layer" ? "text_layer" : "ocr",
        matchedAcademicField: matchedKey,
        fontName: typeof block.font_name === "string" ? block.font_name : null,
        fontSize: typeof block.font_size === "number" && Number.isFinite(block.font_size) ? block.font_size : null,
        fontWeight: block.font_weight === "bold" ? "bold" : block.source === "text_layer" ? "normal" : null,
        fontStyle: block.font_style === "italic" ? "italic" : block.source === "text_layer" ? "normal" : null,
        fontColor: typeof block.font_color === "string" ? block.font_color : null,
      });
    }

    pages.push({
      pageNumber: page.page_number,
      width: page.width,
      height: page.height,
      extractionMethod: page.extraction_method,
      blockCount: pageBlockCount,
      averageConfidence: page.average_confidence ?? null,
    });
  }

  return {
    pageCount: ocr.document.page_count,
    pages,
    fields,
    warnings: Array.isArray(ocr.warnings) ? ocr.warnings : [],
    processingMs: ocr.processing_ms ?? 0,
    extractor: ocr.extractor ?? "rule_based_v1",
  };
}

export async function extractTemplateFieldsWithOcr(
  pdfBytes: Buffer,
  filename: string,
): Promise<TemplateOcrExtractionResult> {
  if (pdfBytes.length === 0) {
    throw new Error("Uploaded PDF file is empty.");
  }
  if (pdfBytes.length > MAX_TEMPLATE_PDF_SIZE) {
    throw new Error("Template PDF must be 10 MB or smaller.");
  }
  if (pdfBytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("Upload a valid PDF file.");
  }

  const safeName = filename.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, "").trim() || "template.pdf";
  const ocrResult = await analyzeDocumentWithOcr(pdfBytes, safeName, "application/pdf", {
    skipForensics: true,
  });
  const mapped = mapOcrResultToTemplateFields(ocrResult);
  console.info("template.ocr_extract", {
    pageCount: mapped.pageCount,
    fieldCount: mapped.fields.length,
    processingMs: mapped.processingMs,
    methods: mapped.pages.map((p) => p.extractionMethod),
  });
  return mapped;
}

export { OcrServiceError };
