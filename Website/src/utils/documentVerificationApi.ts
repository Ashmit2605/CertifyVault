export type FieldMatchStatus =
  | "MATCH"
  | "MISMATCH"
  | "INCONCLUSIVE"
  | "NOT_AVAILABLE";

export type DocumentVerificationState =
  | "VERIFIED_MATCH"
  | "MISMATCH"
  | "MANUAL_REVIEW"
  | "ORIGINAL_NOT_FOUND"
  | "ORIGINAL_FILE_UNAVAILABLE"
  | "PROCESSING_FAILED";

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
  grade?: string | null;
  result_status?: string | null;
  confidence?: number | null;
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

export interface DocumentVerificationReport {
  status: DocumentVerificationState;
  reasons: string[];
  disclaimer: string;
  matchedBy: string[];
  uploadedDocument: {
    sha256: string;
    format: string;
    pageCount: number;
    averageConfidence: number | null;
    extraction: AcademicExtraction;
    warnings: string[];
  } | null;
  originalRecord: {
    certificateId: string;
    certificateNumber: string | null;
    certificateType: string;
    institutionName: string | null;
    issueDate: string | null;
    lifecycleStatus: string;
  } | null;
  originalDocument: {
    format: string;
    pageCount: number;
    averageConfidence: number | null;
    extraction: AcademicExtraction;
    warnings: string[];
  } | null;
  comparison: {
    comparison_status: "COMPLETED" | "PARTIAL" | "FAILED";
    field_results: Record<string, FieldComparisonResult>;
    subject_results: SubjectComparisonItem[];
    summary: Record<FieldMatchStatus, number>;
    visual_analysis: {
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
    };
    warnings: string[];
  } | null;
  ambiguousMatches?: {
    count: number;
    candidates: Array<{
      certificateId: string;
      certificateNumber: string | null;
      certificateType: string;
      institutionName: string | null;
      issueDate: string | null;
    }>;
  };
  cryptographicVerification: {
    checked: boolean;
    vcSignature: {
      status: "VALID" | "INVALID" | "NOT_AVAILABLE" | "ERROR";
      proofKeyId?: string | null;
      detail?: string | null;
    };
    issuerIdentity: {
      status: "ACTIVE" | "INACTIVE" | "UNKNOWN";
      institutionName?: string | null;
    };
    certificateHash: {
      status: "MATCH" | "MISMATCH" | "NOT_AVAILABLE";
      algorithm: "SHA-256";
    };
    blockchain: {
      status:
        | "CONFIRMED"
        | "REVOKED"
        | "MISMATCH"
        | "UNCONFIRMED"
        | "UNAVAILABLE"
        | "NOT_CHECKED";
      network?: string | null;
      txHash?: string | null;
    };
    note: string;
  } | null;
  pdfHashComparison: {
    uploadedSha256: string;
    originalSha256: string | null;
    exactMatch: boolean | null;
    status: "EXACT_MATCH" | "DIFFERENT" | "ORIGINAL_UNAVAILABLE";
    note: string;
  } | null;
  qrAnalysis: {
    present: boolean;
    count: number;
    overallStatus:
      | "VALID_MATCH"
      | "VALID_UNMATCHED"
      | "MISMATCH"
      | "INVALID"
      | "NOT_PRESENT";
    originalQrHashes: string[];
    codes: Array<{
      pageNumber: number;
      rawData: string;
      sha256Hash: string;
      extractedCertificateId: string | null;
      hasSignedToken: boolean;
      tokenSignatureValid: boolean | null;
      tokenError: string | null;
      matchesOriginalQrHash: boolean | null;
      matchesOriginalCertificateId: boolean | null;
      status: string;
    }>;
    summary: string;
  } | null;
  forensicAnalysis: {
    document_kind: "pdf" | "image";
    metadata?: {
      producer?: string | null;
      creator?: string | null;
      author?: string | null;
      title?: string | null;
      creation_date?: string | null;
      modification_date?: string | null;
    } | null;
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
    digital_signatures: Array<{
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
      validation_status?: string;
      summary?: string | null;
    }>;
    ela_mean_error?: number | null;
    ela_max_error?: number | null;
    ela_anomaly_detected: boolean;
    ela_heatmap_base64?: string | null;
    ela_regions?: Array<{
      source: string;
      page_number: number;
      bbox: number[];
      normalized_bbox: number[];
      mean_error: number;
      max_error: number;
      severity: "low" | "medium" | "high";
    }>;
    font_analysis?: {
      analyzed: boolean;
      unique_fonts: string[];
      dominant_font?: string | null;
      dominant_font_size?: number | null;
      non_embedded_font_count: number;
      anomalies: Array<{
        page_number: number;
        text_sample: string;
        font_name: string;
        font_size: number;
        baseline_y: number;
        reason: string;
        sensitive_field: boolean;
      }>;
      notes: string[];
    } | null;
    signature_stamp_analysis?: {
      signature_status: "MATCH" | "SUSPICIOUS" | "MISMATCH" | "NOT_DETECTED" | "NOT_AVAILABLE";
      stamp_status: "MATCH" | "SUSPICIOUS" | "MISMATCH" | "NOT_DETECTED" | "NOT_AVAILABLE";
      signature_similarity?: number | null;
      stamp_similarity?: number | null;
      detected_signatures: Array<{
        region_type: "signature" | "stamp";
        page_number: number;
        bbox: number[];
        normalized_bbox: number[];
        confidence: number;
        preview_base64?: string | null;
      }>;
      detected_stamps: Array<{
        region_type: "signature" | "stamp";
        page_number: number;
        bbox: number[];
        normalized_bbox: number[];
        confidence: number;
        preview_base64?: string | null;
      }>;
      reference_comparison_performed: boolean;
      notes: string[];
      disclaimer?: string;
    } | null;
    flags: string[];
  } | null;
  academicConsistency?: {
    overallStatus: "CONSISTENT" | "VIOLATIONS_FOUND" | "INCONCLUSIVE" | "NOT_APPLICABLE";
    checksPerformed: number;
    passed: number;
    violations: number;
    inconclusive: number;
    gradingProfileName: string;
    checks: Array<{
      key: string;
      label: string;
      status: "PASS" | "VIOLATION" | "INCONCLUSIVE" | "NOT_APPLICABLE";
      expected?: string | number | null;
      actual?: string | number | null;
      tolerance?: string | null;
      detail: string;
    }>;
    note: string;
  } | null;
  templateComparison?: {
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
  } | null;
  authenticityAssessment: {
    authenticityScore: number;
    riskScore: number;
    verdict:
      | "AUTHENTIC"
      | "LOW_RISK"
      | "SUSPICIOUS"
      | "LIKELY_FRAUD"
      | "INCONCLUSIVE"
      | "UNVERIFIED";
    overallOutcome?:
      | "VERIFIED_AUTHENTIC"
      | "VERIFIED_TAMPERED"
      | "SUSPICIOUS"
      | "UNVERIFIED"
      | "INCONCLUSIVE";
    summary: string;
    factors: Array<{
      key: string;
      label: string;
      category: string;
      status: "PASS" | "WARN" | "FAIL" | "INFO";
      weight: number;
      score: number;
      detail: string;
    }>;
    disclaimer: string;
  } | null;
  audit: {
    processedAt: string;
    processingMs: number;
    extractor: string | null;
  };
}

export interface ReferenceVerificationReport {
  found: boolean;
  valid: boolean;
  ocrPerformed: false;
  status: string;
  certificateId: string;
  qrTokenValid: boolean | null;
  qrTokenError: string | null;
  certificate: {
    certificateId: string;
    certificateNumber: string | null;
    certificateType: string;
    title: string;
    studentName: string;
    course: string;
    grade: string | null;
    issueDate: string | null;
    expiryDate: string | null;
    lifecycleStatus: string;
    institutionName: string | null;
    issuerActive: boolean | null;
    certificateHash: string;
    blockchainNetwork: string | null;
    blockchainTxHash: string | null;
    registrationStatus: string;
    hasOriginalPdf: boolean;
  } | null;
  cryptographicChecks: {
    vcSignature: {
      status: "VALID" | "INVALID" | "NOT_AVAILABLE" | "ERROR";
      detail: string;
    };
    blockchain: {
      status:
        | "CONFIRMED"
        | "REVOKED"
        | "MISMATCH"
        | "UNCONFIRMED"
        | "UNAVAILABLE"
        | "NOT_CHECKED";
      network: string | null;
      txHash: string | null;
    };
    storedPdfHash: {
      algorithm: "SHA-256";
      expectedHash: string | null;
      integrityStatus: "MATCH" | "MISMATCH" | "UNAVAILABLE";
    };
  } | null;
  warnings: string[];
}

const apiBaseUrl = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  if (
    typeof body === "object" &&
    body !== null &&
    "message" in body &&
    typeof body.message === "string"
  ) {
    return body.message;
  }
  return fallback;
}

export async function verifyByReferenceApi(
  token: string,
  reference: string,
): Promise<ReferenceVerificationReport> {
  const response = await fetch(`${apiBaseUrl}/verification/reference`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ reference }),
  });
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, "Could not verify this certificate reference."),
    );
  }
  const body: unknown = await response.json();
  if (typeof body !== "object" || body === null || !("data" in body)) {
    throw new Error("The verification service returned an invalid response.");
  }
  return body.data as ReferenceVerificationReport;
}

export async function verifyDocumentUploadApi(
  token: string,
  input: {
    file: File;
    certificateId?: string;
    certificateNumber?: string;
    prn?: string;
    includeDiffMap?: boolean;
  },
): Promise<DocumentVerificationReport> {
  const form = new FormData();
  form.append("file", input.file);
  if (input.includeDiffMap !== undefined) {
    form.append("includeDiffMap", String(input.includeDiffMap));
  }
  if (input.certificateId?.trim()) {
    form.append("certificateId", input.certificateId.trim());
  }
  if (input.certificateNumber?.trim()) {
    form.append("certificateNumber", input.certificateNumber.trim());
  }
  if (input.prn?.trim()) {
    form.append("prn", input.prn.trim());
  }

  const response = await fetch(`${apiBaseUrl}/verification/document`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: form,
  });

  // 502 may still carry a structured PROCESSING_FAILED verification report
  const body: unknown = await response.json().catch(() => null);
  if (
    typeof body === "object" &&
    body !== null &&
    "data" in body &&
    typeof body.data === "object" &&
    body.data !== null &&
    "status" in body.data
  ) {
    return body.data as DocumentVerificationReport;
  }

  if (!response.ok) {
    const message =
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string"
        ? body.message
        : "Document OCR verification failed.";
    throw new Error(message);
  }

  throw new Error("The verification service returned an invalid report.");
}

export async function fetchOriginalCertificatePdfBlob(
  token: string,
  certificateId: string,
): Promise<Blob> {
  const response = await fetch(
    `${apiBaseUrl}/verification/original/${encodeURIComponent(certificateId)}/pdf`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, "Original certificate PDF is unavailable."),
    );
  }
  return response.blob();
}

export type ReportRecipient = "none" | "holder" | "issuer" | "both";
export type IssuerAlertStatus = "open" | "reviewed" | "resolved";

export interface SavedVerificationReportSummary {
  id: number;
  reportRef: string;
  certificateId: string | null;
  verificationMode: "ocr_document" | "reference_lookup" | "qr_signed";
  status: string;
  uiStatus: "verified" | "review" | "failed";
  overallOutcome: string;
  authenticityScore: number | null;
  riskScore: number | null;
  studentName: string | null;
  certificateTitle: string | null;
  institutionName: string | null;
  verifierNote: string | null;
  sentTo: ReportRecipient;
  sentToHolderAt: string | null;
  sentToIssuerAt: string | null;
  issuerStatus: IssuerAlertStatus;
  isSaved: boolean;
  createdAt: string;
  verifierName?: string;
  verifierEmail?: string;
}

export interface SavedVerificationReportDetail extends SavedVerificationReportSummary {
  verifierName: string;
  verifierEmail: string;
  reportJson: Record<string, unknown>;
}

export interface VerifierDashboardResponse {
  stats: {
    total: number;
    verified: number;
    review: number;
    failed: number;
  };
  activity: Array<{ day: string; count: number }>;
  recent: SavedVerificationReportSummary[];
}

export async function saveVerificationReportApi(
  token: string,
  payload: {
    verificationMode: "ocr_document" | "reference_lookup" | "qr_signed";
    certificateId?: string | null;
    status: string;
    overallOutcome: string;
    authenticityScore?: number | null;
    riskScore?: number | null;
    studentName?: string | null;
    certificateTitle?: string | null;
    institutionName?: string | null;
    verifierNote?: string | null;
    reportJson: Record<string, unknown>;
    sendTo: ReportRecipient;
    isSaved?: boolean;
  },
): Promise<{
  report: SavedVerificationReportSummary;
  delivery: { issuerLinked: boolean; holderLinked: boolean };
}> {
  const response = await fetch(`${apiBaseUrl}/verification/reports`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(
      await readErrorMessage(response, "Could not save and send the verification report."),
    );
  }
  const body = (await response.json()) as {
    data: {
      report: SavedVerificationReportSummary;
      delivery: { issuerLinked: boolean; holderLinked: boolean };
    };
  };
  return body.data;
}

export async function listVerifierReportsApi(
  token: string,
  options?: {
    search?: string;
    status?: string;
    savedOnly?: boolean;
    page?: number;
    pageSize?: number;
  },
): Promise<{
  reports: SavedVerificationReportSummary[];
  pagination: { page: number; pageSize: number; total: number };
}> {
  const params = new URLSearchParams();
  if (options?.search) params.set("search", options.search);
  if (options?.status && options.status !== "all") params.set("status", options.status);
  if (options?.savedOnly) params.set("savedOnly", "true");
  if (options?.page) params.set("page", String(options.page));
  if (options?.pageSize) params.set("pageSize", String(options.pageSize));
  const qs = params.toString();
  const response = await fetch(`${apiBaseUrl}/verification/reports${qs ? `?${qs}` : ""}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Could not load verification reports."));
  }
  const body = (await response.json()) as {
    data: {
      reports: SavedVerificationReportSummary[];
      pagination: { page: number; pageSize: number; total: number };
    };
  };
  return body.data;
}

export async function getVerifierDashboardApi(
  token: string,
): Promise<VerifierDashboardResponse> {
  const response = await fetch(`${apiBaseUrl}/verification/reports/dashboard`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Could not load verifier dashboard."));
  }
  const body = (await response.json()) as { data: VerifierDashboardResponse };
  return body.data;
}

export async function toggleSaveReportApi(
  token: string,
  reportId: number,
  isSaved: boolean,
): Promise<SavedVerificationReportSummary> {
  const response = await fetch(`${apiBaseUrl}/verification/reports/${reportId}/save`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ isSaved }),
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Could not update saved state."));
  }
  const body = (await response.json()) as { data: { report: SavedVerificationReportSummary } };
  return body.data.report;
}

export async function getVerificationReportDetailApi(
  token: string,
  reportId: number,
): Promise<SavedVerificationReportDetail> {
  const response = await fetch(`${apiBaseUrl}/verification/reports/${reportId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Could not load report details."));
  }
  const body = (await response.json()) as { data: { report: SavedVerificationReportDetail } };
  return body.data.report;
}

export async function listIssuerVerifierAlertsApi(
  token: string,
): Promise<SavedVerificationReportSummary[]> {
  const response = await fetch(`${apiBaseUrl}/issuer/verifier-alerts`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Could not load verifier alerts."));
  }
  const body = (await response.json()) as {
    data: { alerts: SavedVerificationReportSummary[] };
  };
  return body.data.alerts;
}

export async function updateIssuerVerifierAlertStatusApi(
  token: string,
  reportId: number,
  issuerStatus: IssuerAlertStatus,
): Promise<SavedVerificationReportSummary> {
  const response = await fetch(`${apiBaseUrl}/issuer/verifier-alerts/${reportId}/status`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ issuerStatus }),
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Could not update alert status."));
  }
  const body = (await response.json()) as { data: { report: SavedVerificationReportSummary } };
  return body.data.report;
}

export async function listHolderVerificationReportsApi(
  token: string,
): Promise<SavedVerificationReportSummary[]> {
  const response = await fetch(`${apiBaseUrl}/holder/verification-reports`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error(await readErrorMessage(response, "Could not load verification reports."));
  }
  const body = (await response.json()) as {
    data: { reports: SavedVerificationReportSummary[] };
  };
  return body.data.reports;
}

