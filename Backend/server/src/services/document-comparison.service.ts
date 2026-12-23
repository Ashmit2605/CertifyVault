import type {
  ComparisonResponse,
  FieldComparisonResult,
  VisualAnalysisResult,
} from "./ocr.service.js";

export type DocumentVerificationState =
  | "VERIFIED_MATCH"
  | "MISMATCH"
  | "MANUAL_REVIEW"
  | "ORIGINAL_NOT_FOUND"
  | "ORIGINAL_FILE_UNAVAILABLE"
  | "PROCESSING_FAILED";

export interface CryptographicVerificationSummary {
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
    status: "CONFIRMED" | "REVOKED" | "MISMATCH" | "UNCONFIRMED" | "UNAVAILABLE" | "NOT_CHECKED";
    network?: string | null;
    txHash?: string | null;
  };
  note: string;
}

const CRITICAL_FIELDS = new Set<string>([
  "student_name",
  "prn",
  "institution_name",
  "course",
  "semester",
  "certificate_number",
  "certificate_id",
  "issue_date",
  "total_marks",
  "percentage",
  "sgpa",
  "cgpa",
  "result_status",
  "subjects",
]);

const HIGH_RISK_VISUAL_SSIM_FLOOR = 0.85;

export function evaluateVerificationState(input: {
  comparison: ComparisonResponse;
  crypto: CryptographicVerificationSummary;
  recordStatus: string;
}): {
  state: DocumentVerificationState;
  reasons: string[];
  criticalMismatches: string[];
  inconclusiveFields: string[];
  visualIndicators: string[];
} {
  const criticalMismatches: string[] = [];
  const otherMismatches: string[] = [];
  const inconclusiveFields: string[] = [];
  const visualIndicators: string[] = [];
  const reasons: string[] = [];

  for (const [fieldName, result] of Object.entries(input.comparison.field_results)) {
    const typed = result as FieldComparisonResult;
    if (typed.status === "MISMATCH") {
      if (CRITICAL_FIELDS.has(fieldName)) {
        criticalMismatches.push(fieldName);
      } else {
        otherMismatches.push(fieldName);
      }
    } else if (typed.status === "INCONCLUSIVE") {
      inconclusiveFields.push(fieldName);
    }
  }

  // Visual anomalies are indicators for review, NOT a standalone fraud verdict
  const visual: VisualAnalysisResult = input.comparison.visual_analysis;
  const highSeverityRegions = visual.suspicious_regions.filter(
    (region) => region.severity === "high",
  );
  if (highSeverityRegions.length > 0) {
    visualIndicators.push(
      `${highSeverityRegions.length} high-difference visual region(s) detected across document pages.`,
    );
  }
  if (
    typeof visual.overall_ssim_score === "number" &&
    visual.overall_ssim_score < HIGH_RISK_VISUAL_SSIM_FLOOR
  ) {
    visualIndicators.push(
      `Overall visual similarity (${visual.overall_ssim_score.toFixed(3)}) is below ${HIGH_RISK_VISUAL_SSIM_FLOOR.toFixed(2)}.`,
    );
  }
  if (visual.status === "PARTIAL") {
    visualIndicators.push(
      "Visual comparison was partial (for example, page counts differed).",
    );
  }

  // Check hard cryptographic/lifecycle failures independently of OCR
  if (input.recordStatus === "revoked" || input.crypto.blockchain.status === "REVOKED") {
    reasons.push("The trusted institutional certificate record has been revoked.");
    return {
      state: "MISMATCH",
      reasons,
      criticalMismatches,
      inconclusiveFields,
      visualIndicators,
    };
  }

  if (
    input.crypto.vcSignature.status === "INVALID" ||
    input.crypto.blockchain.status === "MISMATCH" ||
    input.crypto.certificateHash.status === "MISMATCH"
  ) {
    reasons.push("One or more cryptographic integrity checks failed on the institutional record.");
    return {
      state: "MISMATCH",
      reasons,
      criticalMismatches,
      inconclusiveFields,
      visualIndicators,
    };
  }

  if (criticalMismatches.length > 0) {
    reasons.push(
      `Critical field mismatch detected: ${criticalMismatches.join(", ")}.`,
    );
    return {
      state: "MISMATCH",
      reasons,
      criticalMismatches,
      inconclusiveFields,
      visualIndicators,
    };
  }

  const matchedCount = input.comparison.summary.MATCH ?? 0;
  if (matchedCount === 0) {
    reasons.push(
      "No academic fields could be conclusively matched between the uploaded and original documents.",
    );
    return {
      state: "MANUAL_REVIEW",
      reasons,
      criticalMismatches,
      inconclusiveFields,
      visualIndicators,
    };
  }

  if (otherMismatches.length > 0) {
    reasons.push(
      `Non-critical field differences require review: ${otherMismatches.join(", ")}.`,
    );
  }
  if (inconclusiveFields.length > 0) {
    reasons.push(
      `Some fields were inconclusive due to missing data or OCR uncertainty: ${inconclusiveFields.join(", ")}.`,
    );
  }
  if (visualIndicators.length > 0) {
    reasons.push(...visualIndicators);
  }
  if (input.recordStatus === "expired") {
    reasons.push("The institutional certificate record has expired.");
  }
  if (
    input.recordStatus === "pending_registration" ||
    input.crypto.blockchain.status === "UNCONFIRMED"
  ) {
    reasons.push("Blockchain confirmation for the institutional record is pending.");
  }
  if (input.crypto.issuerIdentity.status === "INACTIVE") {
    reasons.push("The issuing institution account is currently inactive.");
  }

  if (
    otherMismatches.length > 0 ||
    inconclusiveFields.length > 0 ||
    visualIndicators.length > 0 ||
    input.recordStatus !== "issued" ||
    input.crypto.issuerIdentity.status === "INACTIVE"
  ) {
    return {
      state: "MANUAL_REVIEW",
      reasons,
      criticalMismatches,
      inconclusiveFields,
      visualIndicators,
    };
  }

  reasons.push(
    "All available compared fields matched the trusted institutional original with no suspicious visual indicators.",
  );
  return {
    state: "VERIFIED_MATCH",
    reasons,
    criticalMismatches,
    inconclusiveFields,
    visualIndicators,
  };
}

