import type { AcademicConsistencyReport } from "./academic-consistency.service.js";
import type { CryptographicVerificationSummary } from "./document-comparison.service.js";
import type {
  ComparisonResponse,
  DocumentForensics,
  TemplateComparisonResult,
} from "./ocr.service.js";

export type AuthenticityVerdict =
  | "AUTHENTIC"
  | "LOW_RISK"
  | "SUSPICIOUS"
  | "LIKELY_FRAUD"
  | "INCONCLUSIVE"
  | "UNVERIFIED";

export type VerificationOutcome =
  | "VERIFIED_AUTHENTIC"
  | "VERIFIED_TAMPERED"
  | "SUSPICIOUS"
  | "UNVERIFIED"
  | "INCONCLUSIVE";

export type FactorStatus = "PASS" | "WARN" | "FAIL" | "INFO";

export interface QrCodeEvaluation {
  pageNumber: number;
  rawData: string;
  sha256Hash: string;
  extractedCertificateId: string | null;
  hasSignedToken: boolean;
  tokenSignatureValid: boolean | null;
  tokenError: string | null;
  matchesOriginalQrHash: boolean | null;
  matchesOriginalCertificateId: boolean | null;
  status:
    | "VALID_MATCH"
    | "INVALID_SIGNATURE"
    | "HASH_MISMATCH"
    | "CERT_ID_MISMATCH"
    | "UNVERIFIED_EXTERNAL"
    | "VALID_NO_ORIGINAL";
}

export interface QrVerificationSummary {
  present: boolean;
  count: number;
  overallStatus:
    | "VALID_MATCH"
    | "VALID_UNMATCHED"
    | "MISMATCH"
    | "INVALID"
    | "NOT_PRESENT";
  originalQrHashes: string[];
  codes: QrCodeEvaluation[];
  summary: string;
}

export interface PdfHashComparison {
  uploadedSha256: string;
  originalSha256: string | null;
  exactMatch: boolean | null;
  status: "EXACT_MATCH" | "DIFFERENT" | "ORIGINAL_UNAVAILABLE";
  note: string;
}

export interface RiskFactor {
  key: string;
  label: string;
  category:
    | "hash"
    | "qr"
    | "crypto"
    | "ocr"
    | "consistency"
    | "signature"
    | "visual"
    | "forensics"
    | "template";
  status: FactorStatus;
  weight: number;
  score: number;
  detail: string;
}

export interface AuthenticityAssessment {
  authenticityScore: number; // 0..100 (higher = more trustworthy)
  riskScore: number; // 0..100 (higher = higher fraud risk)
  verdict: AuthenticityVerdict;
  overallOutcome: VerificationOutcome;
  summary: string;
  factors: RiskFactor[];
  disclaimer: string;
}

const SCORE_DISCLAIMER =
  "This explainable score combines cryptographic, QR, PDF hash, OCR, academic consistency, signature/stamp, visual, template, and forensic signals to assist human review. It never overrides failed cryptographic verification or inactive issuer status.";

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function extractQrCertificateInfo(rawData: string): {
  certificateId: string | null;
  token: string | null;
  requestedVerificationUrl: string | null;
} {
  const trimmed = rawData.trim();
  if (!trimmed) {
    return { certificateId: null, token: null, requestedVerificationUrl: null };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const segments = url.pathname.split("/").filter(Boolean);
      const credIdx = segments.lastIndexOf("credentials");
      const verIdx = segments.lastIndexOf("verification");
      if (verIdx >= 0 && segments[verIdx + 1]) {
        const clean = new URL(url.toString());
        clean.searchParams.delete("token");
        return {
          certificateId: decodeURIComponent(segments[verIdx + 1]!).toUpperCase(),
          token: url.searchParams.get("token")?.trim() || null,
          requestedVerificationUrl: clean.toString(),
        };
      }
      if (credIdx >= 0 && segments[credIdx + 1]) {
        return {
          certificateId: decodeURIComponent(segments[credIdx + 1]!).toUpperCase(),
          token: null,
          requestedVerificationUrl: null,
        };
      }
    } catch {
      return { certificateId: null, token: null, requestedVerificationUrl: null };
    }
  }
  const normalized = trimmed.toUpperCase();
  if (/^CV-\d{4}-[A-Z0-9]{4,}$/.test(normalized)) {
    return { certificateId: normalized, token: null, requestedVerificationUrl: null };
  }
  return { certificateId: null, token: null, requestedVerificationUrl: null };
}

export function computeAuthenticityAssessment(input: {
  pdfHash: PdfHashComparison;
  qr: QrVerificationSummary;
  crypto: CryptographicVerificationSummary | null;
  comparison: ComparisonResponse | null;
  forensics: DocumentForensics | null;
  academicConsistency?: AcademicConsistencyReport | null;
  templateComparison?: TemplateComparisonResult | null;
  recordStatus: string | null;
  originalFound: boolean;
}): AuthenticityAssessment {
  const factors: RiskFactor[] = [];

  // 1. Exact PDF SHA-256 hash comparison
  if (input.pdfHash.status === "EXACT_MATCH") {
    factors.push({
      key: "pdf_sha256",
      label: "Uploaded vs Original PDF Hash",
      category: "hash",
      status: "PASS",
      weight: 30,
      score: 30,
      detail: "Uploaded file is bit-for-bit identical to the trusted original certificate PDF.",
    });
  } else if (input.pdfHash.status === "DIFFERENT") {
    factors.push({
      key: "pdf_sha256",
      label: "Uploaded vs Original PDF Hash",
      category: "hash",
      status: "WARN",
      weight: 30,
      score: 0,
      detail:
        "Uploaded file bytes differ from the stored original PDF (expected for scans, re-saved copies, or modified files).",
    });
  } else {
    factors.push({
      key: "pdf_sha256",
      label: "Uploaded vs Original PDF Hash",
      category: "hash",
      status: "INFO",
      weight: 30,
      score: 0,
      detail: "No original certificate PDF hash is available for byte-level comparison.",
    });
  }

  // 2. Embedded QR code presence, signature validity & hash match
  if (input.qr.overallStatus === "VALID_MATCH") {
    factors.push({
      key: "qr_verification",
      label: "Embedded QR Code & Hash",
      category: "qr",
      status: "PASS",
      weight: 20,
      score: 20,
      detail: input.qr.summary,
    });
  } else if (
    input.qr.overallStatus === "INVALID" ||
    input.qr.overallStatus === "MISMATCH"
  ) {
    factors.push({
      key: "qr_verification",
      label: "Embedded QR Code & Hash",
      category: "qr",
      status: "FAIL",
      weight: 20,
      score: -25,
      detail: input.qr.summary,
    });
  } else if (input.qr.overallStatus === "VALID_UNMATCHED") {
    factors.push({
      key: "qr_verification",
      label: "Embedded QR Code & Hash",
      category: "qr",
      status: "INFO",
      weight: 20,
      score: 6,
      detail: input.qr.summary,
    });
  } else {
    factors.push({
      key: "qr_verification",
      label: "Embedded QR Code & Hash",
      category: "qr",
      status: "INFO",
      weight: 20,
      score: 0,
      detail: "No QR code was detected in the uploaded document.",
    });
  }

  // 3. Independent cryptographic trust (W3C VC, issuer identity, blockchain)
  let hardCryptoFailure = false;
  let inactiveIssuer = false;
  if (input.crypto) {
    if (input.crypto.vcSignature.status === "VALID") {
      factors.push({
        key: "vc_signature",
        label: "W3C Verifiable Credential Signature",
        category: "crypto",
        status: "PASS",
        weight: 15,
        score: 15,
        detail: input.crypto.vcSignature.detail ?? "W3C EdDSA proof verified.",
      });
    } else if (input.crypto.vcSignature.status === "INVALID") {
      hardCryptoFailure = true;
      factors.push({
        key: "vc_signature",
        label: "W3C Verifiable Credential Signature",
        category: "crypto",
        status: "FAIL",
        weight: 15,
        score: -30,
        detail: input.crypto.vcSignature.detail ?? "W3C signature verification failed.",
      });
    } else {
      factors.push({
        key: "vc_signature",
        label: "W3C Verifiable Credential Signature",
        category: "crypto",
        status: "WARN",
        weight: 15,
        score: 0,
        detail: input.crypto.vcSignature.detail ?? "W3C signature unavailable.",
      });
    }

    if (input.crypto.issuerIdentity.status === "INACTIVE") {
      inactiveIssuer = true;
      factors.push({
        key: "issuer_identity",
        label: "Issuer Account Status",
        category: "crypto",
        status: "FAIL",
        weight: 10,
        score: -25,
        detail: "The issuing institution account is inactive.",
      });
    }

    if (input.crypto.blockchain.status === "CONFIRMED") {
      factors.push({
        key: "blockchain_proof",
        label: "Blockchain Hash Proof",
        category: "crypto",
        status: "PASS",
        weight: 15,
        score: 15,
        detail: `Confirmed on ${input.crypto.blockchain.network ?? "blockchain"} and matches institutional hash.`,
      });
    } else if (input.crypto.blockchain.status === "REVOKED") {
      hardCryptoFailure = true;
      factors.push({
        key: "blockchain_proof",
        label: "Blockchain Hash Proof",
        category: "crypto",
        status: "FAIL",
        weight: 15,
        score: -45,
        detail: "Certificate has been revoked on the institutional registry/blockchain.",
      });
    } else if (input.crypto.blockchain.status === "MISMATCH") {
      hardCryptoFailure = true;
      factors.push({
        key: "blockchain_proof",
        label: "Blockchain Hash Proof",
        category: "crypto",
        status: "FAIL",
        weight: 15,
        score: -40,
        detail: "On-chain certificate hash does not match the stored institutional PDF hash.",
      });
    } else {
      factors.push({
        key: "blockchain_proof",
        label: "Blockchain Hash Proof",
        category: "crypto",
        status: "WARN",
        weight: 15,
        score: 0,
        detail: `Blockchain status: ${input.crypto.blockchain.status}.`,
      });
    }
  } else {
    factors.push({
      key: "institutional_record",
      label: "Institutional Record Lookup",
      category: "crypto",
      status: input.originalFound ? "INFO" : "WARN",
      weight: 30,
      score: 0,
      detail: input.originalFound
        ? "Record found; cryptographic verification pending."
        : "No matching trusted institutional record was found.",
    });
  }

  // 4. Structured OCR field comparison
  const mismatchCount = input.comparison?.summary.MISMATCH ?? 0;
  const matchCount = input.comparison?.summary.MATCH ?? 0;
  const inconclusiveCount = input.comparison?.summary.INCONCLUSIVE ?? 0;

  if (input.comparison) {
    if (mismatchCount === 0 && matchCount > 0) {
      factors.push({
        key: "ocr_fields",
        label: "OCR Field & Marks Comparison",
        category: "ocr",
        status: inconclusiveCount === 0 ? "PASS" : "WARN",
        weight: 20,
        score: inconclusiveCount === 0 ? 20 : 12,
        detail: `${matchCount} field(s) matched, 0 mismatched${inconclusiveCount > 0 ? `, ${inconclusiveCount} inconclusive` : ""}.`,
      });
    } else if (mismatchCount > 0) {
      factors.push({
        key: "ocr_fields",
        label: "OCR Field & Marks Comparison",
        category: "ocr",
        status: "FAIL",
        weight: 20,
        score: -Math.min(45, mismatchCount * 15),
        detail: `${mismatchCount} field(s) mismatched against the trusted institutional original.`,
      });
    } else {
      factors.push({
        key: "ocr_fields",
        label: "OCR Field & Marks Comparison",
        category: "ocr",
        status: "WARN",
        weight: 20,
        score: 0,
        detail: "No fields could be conclusively matched between uploaded and original documents.",
      });
    }
  }

  // 5. Academic consistency engine
  if (input.academicConsistency && input.academicConsistency.checksPerformed > 0) {
    const ac = input.academicConsistency;
    if (ac.violations > 0) {
      factors.push({
        key: "academic_consistency",
        label: "Academic Consistency Checks",
        category: "consistency",
        status: "FAIL",
        weight: 15,
        score: -Math.min(25, ac.violations * 12),
        detail: `${ac.violations} consistency violation(s) found (${ac.passed} passed, ${ac.inconclusive} inconclusive).`,
      });
    } else if (ac.inconclusive > 0 && ac.passed === 0) {
      factors.push({
        key: "academic_consistency",
        label: "Academic Consistency Checks",
        category: "consistency",
        status: "INFO",
        weight: 15,
        score: 0,
        detail: `${ac.inconclusive} check(s) inconclusive due to missing fields or low OCR confidence.`,
      });
    } else {
      factors.push({
        key: "academic_consistency",
        label: "Academic Consistency Checks",
        category: "consistency",
        status: "PASS",
        weight: 15,
        score: ac.inconclusive > 0 ? 5 : 10,
        detail: `${ac.passed} academic consistency check(s) passed with 0 violations.`,
      });
    }
  }

  // 6. Digital & visual signature / stamp analysis
  if (input.forensics) {
    const sigStatus = input.forensics.digital_signature_overall_status;
    if (sigStatus === "VALID") {
      factors.push({
        key: "pdf_digital_signature",
        label: "Cryptographic PDF Signature (pyHanko)",
        category: "signature",
        status: "PASS",
        weight: 15,
        score: 12,
        detail: "Embedded cryptographic PDF signature is intact and valid.",
      });
    } else if (sigStatus === "INVALID") {
      hardCryptoFailure = true;
      factors.push({
        key: "pdf_digital_signature",
        label: "Cryptographic PDF Signature (pyHanko)",
        category: "signature",
        status: "FAIL",
        weight: 15,
        score: -30,
        detail: "Embedded cryptographic PDF signature is invalid or modified after signing.",
      });
    } else if (sigStatus === "EXPIRED_OR_REVOKED") {
      factors.push({
        key: "pdf_digital_signature",
        label: "Cryptographic PDF Signature (pyHanko)",
        category: "signature",
        status: "WARN",
        weight: 15,
        score: -10,
        detail: "Embedded PDF signing certificate is expired or revoked.",
      });
    } else if (sigStatus === "UNTRUSTED") {
      factors.push({
        key: "pdf_digital_signature",
        label: "Cryptographic PDF Signature (pyHanko)",
        category: "signature",
        status: "INFO",
        weight: 15,
        score: 2,
        detail: "Embedded PDF signature is intact, but its certificate is not in a configured trust store.",
      });
    } else if (sigStatus === "VALIDATION_UNAVAILABLE") {
      factors.push({
        key: "pdf_digital_signature",
        label: "Cryptographic PDF Signature (pyHanko)",
        category: "signature",
        status: "INFO",
        weight: 15,
        score: 0,
        detail: "PDF digital signature validation service was unavailable (not penalized).",
      });
    }

    const ssa = input.forensics.signature_stamp_analysis;
    if (ssa && ssa.reference_comparison_performed) {
      let sigStampDelta = 0;
      let status: FactorStatus = "PASS";
      const details: string[] = [];
      if (ssa.signature_status === "MISMATCH") {
        sigStampDelta -= 15;
        status = "FAIL";
        details.push("Visual signature does not match approved reference.");
      } else if (ssa.signature_status === "SUSPICIOUS") {
        sigStampDelta -= 6;
        if (status === "PASS") status = "WARN";
        details.push("Visual signature similarity is moderate/suspicious.");
      } else if (ssa.signature_status === "MATCH") {
        sigStampDelta += 6;
        details.push("Visual signature matches approved reference.");
      }
      if (ssa.stamp_status === "MISMATCH") {
        sigStampDelta -= 15;
        status = "FAIL";
        details.push("Visual stamp/seal does not match approved reference.");
      } else if (ssa.stamp_status === "SUSPICIOUS") {
        sigStampDelta -= 6;
        if (status === "PASS") status = "WARN";
        details.push("Visual stamp/seal similarity is moderate/suspicious.");
      } else if (ssa.stamp_status === "MATCH") {
        sigStampDelta += 6;
        details.push("Visual stamp/seal matches approved reference.");
      }
      factors.push({
        key: "visual_signature_stamp",
        label: "Visual Signature & Stamp Comparison",
        category: "signature",
        status,
        weight: 10,
        score: Math.max(-20, Math.min(10, sigStampDelta)),
        detail: details.join(" ") + " (Supporting evidence only.)",
      });
    }
  }

  // 7. Visual similarity & SSIM (avoid double-penalizing with OCR mismatch)
  if (input.comparison && input.comparison.visual_analysis.status !== "SKIPPED") {
    const ssim = input.comparison.visual_analysis.overall_ssim_score;
    const highRegions = input.comparison.visual_analysis.suspicious_regions.filter(
      (r) => r.severity === "high",
    ).length;
    if (typeof ssim === "number" && ssim >= 0.95 && highRegions === 0) {
      factors.push({
        key: "visual_similarity",
        label: "Visual Document Similarity (SSIM)",
        category: "visual",
        status: "PASS",
        weight: 10,
        score: 10,
        detail: `High structural similarity (${(ssim * 100).toFixed(1)}%) with no high-difference regions.`,
      });
    } else if (highRegions > 0 || (typeof ssim === "number" && ssim < 0.75)) {
      // Halve penalty when OCR mismatch already penalized the underlying edit
      const penalty = mismatchCount > 0 ? -5 : -12;
      factors.push({
        key: "visual_similarity",
        label: "Visual Document Similarity (SSIM)",
        category: "visual",
        status: "WARN",
        weight: 10,
        score: penalty,
        detail: `SSIM=${typeof ssim === "number" ? (ssim * 100).toFixed(1) + "%" : "n/a"}, ${highRegions} high-diff region(s)${mismatchCount > 0 ? " (deduplicated with OCR mismatch)" : ""}.`,
      });
    } else {
      factors.push({
        key: "visual_similarity",
        label: "Visual Document Similarity (SSIM)",
        category: "visual",
        status: "INFO",
        weight: 10,
        score: 4,
        detail: `SSIM=${typeof ssim === "number" ? (ssim * 100).toFixed(1) + "%" : "n/a"} (minor scan/rendering variance possible).`,
      });
    }
  }

  // 8. PDF metadata, incremental updates, overlay annotations, font/span & ELA (grouped, capped)
  if (input.forensics) {
    let forensicPenalty = 0;
    const details: string[] = [];
    if (input.forensics.suspicious_producer_detected) {
      forensicPenalty += 10;
      details.push(`Editing tool in metadata (${input.forensics.suspicious_producer_match}).`);
    }
    if (input.forensics.modified_after_creation) {
      forensicPenalty += 5;
      details.push("Modification date significantly later than creation date.");
    }
    if (input.forensics.has_incremental_updates) {
      forensicPenalty += 6;
      details.push(`${input.forensics.eof_marker_count} %%EOF markers (incremental updates).`);
    }
    if (input.forensics.overlay_annotation_count > 0) {
      forensicPenalty += 8;
      details.push(`${input.forensics.overlay_annotation_count} overlay annotation(s).`);
    }
    const fontAnomalies = input.forensics.font_analysis?.anomalies?.length ?? 0;
    if (fontAnomalies > 0) {
      forensicPenalty += Math.min(10, fontAnomalies * 4);
      details.push(`${fontAnomalies} font/baseline span anomaly(ies) in sensitive lines.`);
    }
    if (input.forensics.ela_anomaly_detected) {
      forensicPenalty += 8;
      details.push("Spatial ELA detected uneven JPEG error levels.");
    }
    if (forensicPenalty > 0) {
      factors.push({
        key: "document_forensics",
        label: "PDF Metadata, Font/Span & ELA Forensics",
        category: "forensics",
        status: forensicPenalty >= 18 ? "FAIL" : "WARN",
        weight: 10,
        score: -Math.min(22, forensicPenalty),
        detail: details.join(" "),
      });
    } else {
      factors.push({
        key: "document_forensics",
        label: "PDF Metadata, Font/Span & ELA Forensics",
        category: "forensics",
        status: "PASS",
        weight: 10,
        score: 5,
        detail: "No editing-tool metadata, incremental updates, overlay annotations, font anomalies, or ELA anomalies detected.",
      });
    }
  }

  // 9. Template/layout geometry comparison
  if (input.templateComparison && input.templateComparison.status !== "NOT_AVAILABLE") {
    const tc = input.templateComparison;
    if (tc.status === "MATCH") {
      factors.push({
        key: "template_layout",
        label: "Institutional Template Layout",
        category: "template",
        status: "PASS",
        weight: 5,
        score: 5,
        detail: tc.summary,
      });
    } else {
      factors.push({
        key: "template_layout",
        label: "Institutional Template Layout",
        category: "template",
        status: "WARN",
        weight: 5,
        score: -Math.min(10, tc.deviations.length * 4),
        detail: tc.summary,
      });
    }
  }

  // Combine into bounded 0..100 score
  let rawScore = input.originalFound ? 20 : 15;
  for (const factor of factors) {
    rawScore += factor.score;
  }

  const exactAuthentic =
    input.pdfHash.status === "EXACT_MATCH" &&
    !hardCryptoFailure &&
    !inactiveIssuer &&
    input.recordStatus === "issued";

  if (exactAuthentic) {
    rawScore = 100;
  }

  // Hard security invariants: AI score can NEVER override crypto failures or inactive issuer
  if (hardCryptoFailure) rawScore = Math.min(rawScore, 20);
  if (inactiveIssuer) rawScore = Math.min(rawScore, 30);
  if (input.recordStatus === "revoked") rawScore = Math.min(rawScore, 10);
  if (
    input.qr.overallStatus === "INVALID" ||
    input.qr.overallStatus === "MISMATCH"
  ) {
    rawScore = Math.min(rawScore, 35);
  }
  if (mismatchCount > 0) rawScore = Math.min(rawScore, 45);

  const authenticityScore = clampScore(rawScore);
  const riskScore = clampScore(100 - authenticityScore);

  const insufficientEvidence =
    input.originalFound &&
    !exactAuthentic &&
    !hardCryptoFailure &&
    !inactiveIssuer &&
    mismatchCount === 0 &&
    matchCount === 0;

  let verdict: AuthenticityVerdict;
  let overallOutcome: VerificationOutcome;
  let summary: string;

  if (!input.originalFound && input.qr.overallStatus !== "INVALID") {
    verdict = "UNVERIFIED";
    overallOutcome = "UNVERIFIED";
    summary =
      "No matching trusted institutional record was found, so authenticity could not be established.";
  } else if (
    hardCryptoFailure ||
    input.recordStatus === "revoked" ||
    authenticityScore < 35
  ) {
    verdict = "LIKELY_FRAUD";
    overallOutcome = "VERIFIED_TAMPERED";
    summary =
      "High-severity integrity failures (revocation, invalid signature/QR, or hash/field mismatch) indicate a tampered or fraudulent document.";
  } else if (inactiveIssuer) {
    verdict = "SUSPICIOUS";
    overallOutcome = "SUSPICIOUS";
    summary = "The issuing institution account is inactive; manual review is required.";
  } else if (insufficientEvidence) {
    verdict = "INCONCLUSIVE";
    overallOutcome = "INCONCLUSIVE";
    summary =
      "Insufficient readable or verifiable evidence to confirm authenticity or tampering.";
  } else if (authenticityScore < 65 || mismatchCount > 0) {
    verdict = "SUSPICIOUS";
    overallOutcome = mismatchCount > 0 ? "VERIFIED_TAMPERED" : "SUSPICIOUS";
    summary =
      "Significant discrepancies or suspicious forensic indicators were detected. Manual investigation is recommended.";
  } else if (authenticityScore < 85) {
    verdict = "LOW_RISK";
    overallOutcome = "SUSPICIOUS";
    summary =
      "No major tampering was detected, though minor differences (scan quality, missing QR, or metadata warnings) warrant review.";
  } else {
    verdict = "AUTHENTIC";
    overallOutcome = "VERIFIED_AUTHENTIC";
    summary = exactAuthentic
      ? "Uploaded PDF matches the trusted original certificate bit-for-bit (SHA-256) with valid registry status."
      : "Uploaded document passed cryptographic, QR, OCR, academic consistency, and forensic checks.";
  }

  return {
    authenticityScore,
    riskScore,
    verdict,
    overallOutcome,
    summary,
    factors,
    disclaimer: SCORE_DISCLAIMER,
  };
}

export function buildNotPresentQrSummary(
  originalQrHashes: string[],
): QrVerificationSummary {
  return {
    present: false,
    count: 0,
    overallStatus: "NOT_PRESENT",
    originalQrHashes,
    codes: [],
    summary: "No QR code was detected in the uploaded document.",
  };
}
