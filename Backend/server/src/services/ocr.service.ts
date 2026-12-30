export type OcrErrorCode =
  | "OCR_SERVICE_NOT_CONFIGURED"
  | "OCR_SERVICE_UNAVAILABLE"
  | "OCR_TIMEOUT"
  | "OCR_REQUEST_FAILED"
  | "OCR_INVALID_RESPONSE";

export class OcrServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code: OcrErrorCode,
  ) {
    super(message);
    this.name = "OcrServiceError";
  }
}

export interface ExtractedField {
  value: string | number | boolean | null;
  confidence: number | null;
  raw_text?: string | null;
  page_number?: number | null;
}

export interface SubjectResult {
  subject_code?: string | null;
  subject_name: string;
  marks_obtained?: number | null;
  max_marks?: number | null;
  internal_marks?: number | null;
  external_marks?: number | null;
  practical_marks?: number | null;
  credits?: number | null;
  grade?: string | null;
  result_status?: string | null;
  confidence?: number | null;
  raw_text?: string | null;
  page_number?: number | null;
}

export interface AcademicExtraction {
  student_name: ExtractedField;
  prn: ExtractedField;
  institution_name: ExtractedField;
  university_name: ExtractedField;
  course: ExtractedField;
  department: ExtractedField;
  semester: ExtractedField;
  examination_name: ExtractedField;
  academic_year: ExtractedField;
  issue_date: ExtractedField;
  certificate_number: ExtractedField;
  certificate_id: ExtractedField;
  certificate_type: ExtractedField;
  subjects: SubjectResult[];
  total_marks: ExtractedField;
  max_total_marks: ExtractedField;
  percentage: ExtractedField;
  sgpa: ExtractedField;
  cgpa: ExtractedField;
  result_status: ExtractedField;
  authorized_signatory: ExtractedField;
}

export interface DetectedQrCode {
  page_number: number;
  data: string;
  sha256_hash: string;
  bbox: number[][];
}

export interface PdfMetadataInfo {
  producer?: string | null;
  creator?: string | null;
  author?: string | null;
  title?: string | null;
  creation_date?: string | null;
  modification_date?: string | null;
}

export interface PdfDigitalSignatureInfo {
  field_name?: string | null;
  subfilter?: string | null;
  signer_name?: string | null;
  issuer_name?: string | null;
  reason?: string | null;
  signing_time?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  cryptographically_intact?: boolean | null;
  chain_trusted?: boolean | null;
  revocation_status?: string | null;
  covers_full_document: boolean;
  modified_after_signing: boolean;
  validation_status?:
    | "VALID"
    | "INVALID_SIGNATURE"
    | "UNTRUSTED_CERT"
    | "EXPIRED_OR_REVOKED"
    | "MODIFIED_AFTER_SIGNING"
    | "VALIDATION_UNAVAILABLE";
  summary?: string | null;
}

export interface VisualRegionMatch {
  region_type: "signature" | "stamp";
  page_number: number;
  bbox: number[];
  normalized_bbox: number[];
  confidence: number;
  preview_base64?: string | null;
}

export interface SignatureStampAnalysis {
  signature_status: "MATCH" | "SUSPICIOUS" | "MISMATCH" | "NOT_DETECTED" | "NOT_AVAILABLE";
  stamp_status: "MATCH" | "SUSPICIOUS" | "MISMATCH" | "NOT_DETECTED" | "NOT_AVAILABLE";
  signature_similarity?: number | null;
  stamp_similarity?: number | null;
  detected_signatures: VisualRegionMatch[];
  detected_stamps: VisualRegionMatch[];
  reference_comparison_performed: boolean;
  notes: string[];
  disclaimer?: string;
}

export interface ElaAnomalyRegion {
  source: "uploaded_image" | "pdf_embedded_image";
  page_number: number;
  bbox: number[];
  normalized_bbox: number[];
  mean_error: number;
  max_error: number;
  severity: "low" | "medium" | "high";
}

export interface FontSpanAnomaly {
  page_number: number;
  text_sample: string;
  font_name: string;
  font_size: number;
  baseline_y: number;
  reason: string;
  sensitive_field: boolean;
}

export interface FontAnalysisResult {
  analyzed: boolean;
  unique_fonts: string[];
  dominant_font?: string | null;
  dominant_font_size?: number | null;
  non_embedded_font_count: number;
  anomalies: FontSpanAnomaly[];
  notes: string[];
}

export interface TemplateComparisonResult {
  status: "MATCH" | "DEVIATIONS_FOUND" | "NOT_AVAILABLE";
  template_page_width?: number | null;
  template_page_height?: number | null;
  uploaded_page_width?: number | null;
  uploaded_page_height?: number | null;
  dimension_match?: boolean | null;
  deviations: Array<{
    field_name: string;
    field_type: string;
    reason: string;
    severity: string;
  }>;
  summary: string;
}

export interface DocumentForensics {
  document_kind: "pdf" | "image";
  metadata?: PdfMetadataInfo | null;
  suspicious_producer_detected: boolean;
  suspicious_producer_match?: string | null;
  modified_after_creation: boolean;
  eof_marker_count: number;
  has_incremental_updates: boolean;
  annotation_count: number;
  overlay_annotation_count: number;
  embedded_font_count: number;
  embedded_image_count: number;
  digital_signatures_present: boolean;
  digital_signature_overall_status?:
    | "VALID"
    | "INVALID"
    | "UNTRUSTED"
    | "EXPIRED_OR_REVOKED"
    | "UNSIGNED"
    | "VALIDATION_UNAVAILABLE";
  digital_signatures: PdfDigitalSignatureInfo[];
  ela_mean_error?: number | null;
  ela_max_error?: number | null;
  ela_anomaly_detected: boolean;
  ela_heatmap_base64?: string | null;
  ela_regions?: ElaAnomalyRegion[];
  font_analysis?: FontAnalysisResult | null;
  signature_stamp_analysis?: SignatureStampAnalysis | null;
  flags: string[];
}

export interface OcrAnalysisResponse {
  success: boolean;
  document: {
    format: "pdf" | "png" | "jpg" | "jpeg";
    page_count: number;
    filename?: string | null;
    size_bytes?: number | null;
    mime_type?: string | null;
  };
  extraction: AcademicExtraction;
  raw_text: string;
  average_confidence: number | null;
  pages: Array<{
    page_number: number;
    width: number;
    height: number;
    extraction_method: "text_layer" | "ocr" | "hybrid";
    text: string;
    average_confidence: number | null;
    rotation_corrected_degrees: number;
    blocks: Array<{
      text: string;
      bbox: number[][];
      confidence: number;
      source: "text_layer" | "ocr";
      font_name?: string | null;
      font_size?: number | null;
      font_weight?: "normal" | "bold" | null;
      font_style?: "normal" | "italic" | null;
      font_color?: string | null;
    }>;
    warnings: string[];
  }>;
  qr_codes?: DetectedQrCode[];
  forensics?: DocumentForensics | null;
  warnings: string[];
  extractor: string;
  processing_ms: number;
  note?: string;
}

export type FieldMatchStatus =
  | "MATCH"
  | "MISMATCH"
  | "INCONCLUSIVE"
  | "NOT_AVAILABLE";

export interface FieldComparisonResult {
  uploaded: unknown;
  original: unknown;
  uploaded_normalized?: unknown;
  original_normalized?: unknown;
  uploaded_confidence?: number | null;
  original_confidence?: number | null;
  status: FieldMatchStatus;
  reason?: string | null;
}

export interface SubjectComparisonItem {
  subject_key: string;
  subject_name_uploaded?: string | null;
  subject_name_original?: string | null;
  marks_uploaded?: number | null;
  marks_original?: number | null;
  max_marks_uploaded?: number | null;
  max_marks_original?: number | null;
  grade_uploaded?: string | null;
  grade_original?: string | null;
  status: FieldMatchStatus;
  reason?: string | null;
}

export interface SuspiciousRegion {
  page_number: number;
  bbox: number[];
  normalized_bbox: number[];
  area_ratio: number;
  mean_diff: number;
  severity: "low" | "medium" | "high";
}

export interface VisualAnalysisResult {
  status: "COMPLETED" | "PARTIAL" | "FAILED" | "SKIPPED";
  overall_ssim_score?: number | null;
  uploaded_page_count: number;
  original_page_count: number;
  pages: Array<{
    page_number: number;
    compared: boolean;
    alignment_method?: string | null;
    alignment_quality?: number | null;
    ssim_score?: number | null;
    suspicious_regions: SuspiciousRegion[];
    diff_map_base64?: string | null;
    warnings: string[];
  }>;
  suspicious_regions: SuspiciousRegion[];
  warnings: string[];
  disclaimer?: string;
}

export interface ComparisonResponse {
  comparison_status: "COMPLETED" | "PARTIAL" | "FAILED";
  field_results: Record<string, FieldComparisonResult>;
  subject_results: SubjectComparisonItem[];
  summary: Record<FieldMatchStatus, number>;
  visual_analysis: VisualAnalysisResult;
  warnings: string[];
}

export interface OcrHealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  ocr_engine: {
    enabled: boolean;
    initialized: boolean;
    model_available: boolean;
    provider: string;
    paddle_version?: string | null;
    paddleocr_version?: string | null;
    language?: string | null;
    device?: string | null;
    error?: string | null;
  };
}

export interface OcrServiceClient {
  checkHealth(): Promise<OcrHealthResponse>;
  analyzeDocument(
    content: Buffer,
    filename: string,
    mimeType: string,
    options?: {
      lang?: string;
      referenceSignature?: { content: Buffer; filename: string; mimeType: string };
      referenceStamp?: { content: Buffer; filename: string; mimeType: string };
    },
  ): Promise<OcrAnalysisResponse>;
  compareTemplate?(input: {
    templateLayout: Record<string, unknown> | null;
    uploadedPages: Array<Record<string, unknown>>;
  }): Promise<TemplateComparisonResult>;
  compareDocuments(input: {
    uploadedExtraction: AcademicExtraction;
    originalExtraction: AcademicExtraction;
    uploadedFile?: { content: Buffer; filename: string; mimeType: string };
    originalFile?: { content: Buffer; filename: string; mimeType: string };
    includeDiffMap?: boolean;
  }): Promise<ComparisonResponse>;
}

interface OcrConfig {
  baseUrl: string;
  token: string;
  timeoutMs: number;
}

function getOcrConfig(requireToken: boolean): OcrConfig {
  const rawUrl = process.env.OCR_SERVICE_URL?.trim() ?? "";
  const token = process.env.OCR_SERVICE_TOKEN?.trim() ?? "";
  const parsedTimeout = Number(process.env.OCR_REQUEST_TIMEOUT_MS ?? 180_000);
  const timeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout >= 1_000
      ? Math.min(parsedTimeout, 300_000)
      : 180_000;

  if (!rawUrl) {
    throw new OcrServiceError(
      "The OCR verification service is not configured.",
      503,
      "OCR_SERVICE_NOT_CONFIGURED",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new OcrServiceError(
      "The OCR verification service configuration is invalid.",
      503,
      "OCR_SERVICE_NOT_CONFIGURED",
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new OcrServiceError(
      "The OCR verification service configuration is invalid.",
      503,
      "OCR_SERVICE_NOT_CONFIGURED",
    );
  }

  if (requireToken && !token) {
    throw new OcrServiceError(
      "Internal OCR service authentication token is not configured.",
      503,
      "OCR_SERVICE_NOT_CONFIGURED",
    );
  }

  return {
    baseUrl: rawUrl.replace(/\/+$/, ""),
    token,
    timeoutMs,
  };
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

async function parseJsonOrThrow<T>(
  response: Response,
  operation: string,
): Promise<T> {
  if (!response.ok) {
    let detail = `${operation} failed with status ${response.status}.`;
    try {
      const body: unknown = await response.json();
      if (
        typeof body === "object" &&
        body !== null &&
        "detail" in body &&
        typeof body.detail === "string"
      ) {
        detail = body.detail.slice(0, 300);
      }
    } catch {
      // ignore non-JSON error body
    }

    const mappedStatus =
      response.status === 400 || response.status === 413 || response.status === 415
        ? response.status
        : response.status === 401 || response.status === 403
          ? 502
          : 503;

    throw new OcrServiceError(
      detail,
      mappedStatus,
      response.status >= 500 ? "OCR_SERVICE_UNAVAILABLE" : "OCR_REQUEST_FAILED",
    );
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new OcrServiceError(
      `The OCR service returned an invalid response for ${operation}.`,
      502,
      "OCR_INVALID_RESPONSE",
    );
  }
}

export async function checkOcrServiceHealth(): Promise<OcrHealthResponse> {
  const config = getOcrConfig(false);
  try {
    const response = await fetch(`${config.baseUrl}/api/v1/health`, {
      method: "GET",
      signal: AbortSignal.timeout(Math.min(config.timeoutMs, 10_000)),
    });
    return await parseJsonOrThrow<OcrHealthResponse>(
      response,
      "OCR health check",
    );
  } catch (error) {
    if (error instanceof OcrServiceError) throw error;
    if (isAbortError(error)) {
      throw new OcrServiceError(
        "The OCR verification service timed out.",
        504,
        "OCR_TIMEOUT",
      );
    }
    throw new OcrServiceError(
      "The OCR verification service is currently unavailable.",
      503,
      "OCR_SERVICE_UNAVAILABLE",
    );
  }
}

export async function analyzeDocumentWithOcr(
  content: Buffer,
  filename: string,
  mimeType: string,
  options?: {
    lang?: string;
    skipForensics?: boolean;
    referenceSignature?: { content: Buffer; filename: string; mimeType: string };
    referenceStamp?: { content: Buffer; filename: string; mimeType: string };
  },
): Promise<OcrAnalysisResponse> {
  const config = getOcrConfig(true);
  const form = new FormData();
  const blob = new Blob([new Uint8Array(content)], { type: mimeType });
  form.append("file", blob, filename);
  if (options?.lang) form.append("lang", options.lang);
  if (options?.skipForensics) form.append("skip_forensics", "true");
  if (options?.referenceSignature) {
    form.append(
      "reference_signature",
      new Blob([new Uint8Array(options.referenceSignature.content)], {
        type: options.referenceSignature.mimeType,
      }),
      options.referenceSignature.filename,
    );
  }
  if (options?.referenceStamp) {
    form.append(
      "reference_stamp",
      new Blob([new Uint8Array(options.referenceStamp.content)], {
        type: options.referenceStamp.mimeType,
      }),
      options.referenceStamp.filename,
    );
  }

  try {
    const response = await fetch(`${config.baseUrl}/api/v1/ocr/analyze`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
      },
      body: form,
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    const parsed = await parseJsonOrThrow<OcrAnalysisResponse>(
      response,
      "OCR document analysis",
    );
    if (!parsed || parsed.success !== true || !parsed.extraction) {
      throw new OcrServiceError(
        "The OCR service returned an incomplete analysis payload.",
        502,
        "OCR_INVALID_RESPONSE",
      );
    }
    return parsed;
  } catch (error) {
    if (error instanceof OcrServiceError) throw error;
    if (isAbortError(error)) {
      throw new OcrServiceError(
        "Document OCR analysis timed out.",
        504,
        "OCR_TIMEOUT",
      );
    }
    throw new OcrServiceError(
      "The OCR verification service is currently unavailable.",
      503,
      "OCR_SERVICE_UNAVAILABLE",
    );
  }
}

export async function compareDocumentsWithOcr(input: {
  uploadedExtraction: AcademicExtraction;
  originalExtraction: AcademicExtraction;
  uploadedFile?: { content: Buffer; filename: string; mimeType: string };
  originalFile?: { content: Buffer; filename: string; mimeType: string };
  includeDiffMap?: boolean;
}): Promise<ComparisonResponse> {
  const config = getOcrConfig(true);
  const form = new FormData();
  form.append("uploaded_extraction", JSON.stringify(input.uploadedExtraction));
  form.append("original_extraction", JSON.stringify(input.originalExtraction));
  form.append("include_diff_map", String(Boolean(input.includeDiffMap)));

  if (input.uploadedFile && input.originalFile) {
    form.append(
      "uploaded_file",
      new Blob([new Uint8Array(input.uploadedFile.content)], {
        type: input.uploadedFile.mimeType,
      }),
      input.uploadedFile.filename,
    );
    form.append(
      "original_file",
      new Blob([new Uint8Array(input.originalFile.content)], {
        type: input.originalFile.mimeType,
      }),
      input.originalFile.filename,
    );
  }

  try {
    const response = await fetch(`${config.baseUrl}/api/v1/comparison/compare`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.token}`,
      },
      body: form,
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    const parsed = await parseJsonOrThrow<ComparisonResponse>(
      response,
      "document comparison",
    );
    if (!parsed || !parsed.field_results || !parsed.visual_analysis) {
      throw new OcrServiceError(
        "The OCR service returned an incomplete comparison payload.",
        502,
        "OCR_INVALID_RESPONSE",
      );
    }
    return parsed;
  } catch (error) {
    if (error instanceof OcrServiceError) throw error;
    if (isAbortError(error)) {
      throw new OcrServiceError(
        "Document comparison timed out.",
        504,
        "OCR_TIMEOUT",
      );
    }
    throw new OcrServiceError(
      "The OCR verification service is currently unavailable.",
      503,
      "OCR_SERVICE_UNAVAILABLE",
    );
  }
}

export async function compareTemplateWithOcr(input: {
  templateLayout: Record<string, unknown> | null;
  uploadedPages: Array<Record<string, unknown>>;
}): Promise<TemplateComparisonResult> {
  const config = getOcrConfig(true);
  const response = await fetch(`${config.baseUrl}/api/v1/comparison/template`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      template_layout: input.templateLayout,
      uploaded_pages: input.uploadedPages,
    }),
    signal: AbortSignal.timeout(Math.min(config.timeoutMs, 15_000)),
  });
  return parseJsonOrThrow<TemplateComparisonResult>(
    response,
    "template comparison",
  );
}

export const defaultOcrServiceClient: OcrServiceClient = {
  checkHealth: checkOcrServiceHealth,
  analyzeDocument: analyzeDocumentWithOcr,
  compareDocuments: compareDocumentsWithOcr,
  compareTemplate: compareTemplateWithOcr,
};

