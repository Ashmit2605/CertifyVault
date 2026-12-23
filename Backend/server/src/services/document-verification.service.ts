import { createHash } from "node:crypto";
import { db } from "../db/index.js";
import { certificateAuditLogs } from "../db/schema.js";
import {
  runAcademicConsistencyChecks,
  type AcademicConsistencyReport,
} from "./academic-consistency.service.js";
import { getCertificateProofFromChain } from "./blockchain.service.js";
import {
  evaluateVerificationState,
  type CryptographicVerificationSummary,
  type DocumentVerificationState,
} from "./document-comparison.service.js";
import {
  computeAuthenticityAssessment,
  extractQrCertificateInfo,
  type AuthenticityAssessment,
  type PdfHashComparison,
  type QrCodeEvaluation,
  type QrVerificationSummary,
} from "./fraud-scoring.service.js";
import {
  defaultOcrServiceClient,
  OcrServiceError,
  type ComparisonResponse,
  type DetectedQrCode,
  type DocumentForensics,
  type OcrAnalysisResponse,
  type OcrServiceClient,
  type TemplateComparisonResult,
} from "./ocr.service.js";
import {
  lookupOriginalCertificate,
  type OriginalCertificateCandidate,
  type OriginalLookupResult,
} from "./original-certificate-lookup.service.js";
import { verifyCertificateQrToken } from "./qr-token.service.js";
import { verifySignedW3cCredential } from "./w3c-credential.service.js";

export type AllowedDocumentMime =
  | "application/pdf"
  | "image/png"
  | "image/jpeg";

export interface DetectedDocumentType {
  mimeType: AllowedDocumentMime;
  extension: "pdf" | "png" | "jpg";
}

export function detectVerificationDocumentType(
  contents: Buffer,
): DetectedDocumentType | null {
  if (contents.subarray(0, 5).toString("ascii") === "%PDF-") {
    return { mimeType: "application/pdf", extension: "pdf" };
  }
  if (
    contents
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    return { mimeType: "image/png", extension: "png" };
  }
  if (
    contents[0] === 0xff &&
    contents[1] === 0xd8 &&
    contents[2] === 0xff
  ) {
    return { mimeType: "image/jpeg", extension: "jpg" };
  }
  return null;
}

export interface DocumentVerificationInput {
  fileBuffer: Buffer;
  filename: string;
  declaredMimeType?: string;
  includeDiffMap?: boolean;
  langHint?: string;
  actorClerkUserId?: string;
  hints?: {
    institutionId?: number | null;
    certificateId?: string | null;
    certificateNumber?: string | null;
    prn?: string | null;
  };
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
    extraction: OcrAnalysisResponse["extraction"];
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
    extraction: OcrAnalysisResponse["extraction"];
    warnings: string[];
  } | null;
  comparison: ComparisonResponse | null;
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
  cryptographicVerification: CryptographicVerificationSummary | null;
  pdfHashComparison: PdfHashComparison | null;
  qrAnalysis: QrVerificationSummary | null;
  forensicAnalysis: DocumentForensics | null;
  academicConsistency: AcademicConsistencyReport | null;
  templateComparison: TemplateComparisonResult | null;
  authenticityAssessment: AuthenticityAssessment | null;
  audit: {
    processedAt: string;
    processingMs: number;
    extractor: string | null;
  };
}

export interface DocumentVerificationDependencies {
  ocrClient: OcrServiceClient;
  lookupOriginal: (
    extraction: OcrAnalysisResponse["extraction"],
    hints?: DocumentVerificationInput["hints"],
  ) => Promise<OriginalLookupResult>;
  verifyW3cCredential: (
    credential: Record<string, unknown>,
    expectedDigest?: string,
  ) => Promise<boolean>;
  getBlockchainProof: (certificateId: string) => Promise<{
    fileHash: string;
    revoked: boolean;
  }>;
  verifyQrToken: (
    token: string,
    expectedVerificationUrl?: string,
  ) => Promise<{ certificateId: string; issuerId: number }>;
}

const defaultDeps: DocumentVerificationDependencies = {
  ocrClient: defaultOcrServiceClient,
  lookupOriginal: lookupOriginalCertificate,
  verifyW3cCredential: verifySignedW3cCredential,
  getBlockchainProof: getCertificateProofFromChain,
  verifyQrToken: verifyCertificateQrToken,
};

const REPORT_DISCLAIMER =
  "OCR and visual comparison are analytical indicators and do not by themselves prove authenticity or fraud. Cryptographic verification (W3C VC signature and blockchain proof) is evaluated independently.";

async function runCryptographicChecks(
  candidate: OriginalCertificateCandidate,
  originalPdf: Buffer,
  deps: DocumentVerificationDependencies,
): Promise<CryptographicVerificationSummary> {
  // 1. Verify stored PDF SHA-256 against institutional DB hash
  const actualHash = createHash("sha256").update(originalPdf).digest("hex");
  const hashMatch =
    actualHash.toLowerCase() === candidate.certificateHash.toLowerCase();

  // 2. Verify W3C Verifiable Credential signature independently (existing service)
  let vcSignature: CryptographicVerificationSummary["vcSignature"] = {
    status: "NOT_AVAILABLE",
    proofKeyId: null,
    detail: "No signed W3C credential stored for this record.",
  };
  if (candidate.credentialJson) {
    try {
      const verified = await deps.verifyW3cCredential(
        candidate.credentialJson,
        candidate.credentialDigest ?? undefined,
      );
      vcSignature = {
        status: verified ? "VALID" : "INVALID",
        proofKeyId: candidate.proofKeyId,
        detail: verified
          ? "W3C EdDSA Data Integrity proof verified."
          : "W3C credential signature or digest verification failed.",
      };
    } catch {
      vcSignature = {
        status: "ERROR",
        proofKeyId: candidate.proofKeyId,
        detail: "Could not execute W3C credential signature verification.",
      };
    }
  }

  // 3. Verify blockchain proof independently (existing service)
  let blockchain: CryptographicVerificationSummary["blockchain"] = {
    status: "NOT_CHECKED",
    network: candidate.blockchainNetwork,
    txHash: candidate.blockchainTxHash,
  };
  if (candidate.status === "revoked") {
    blockchain = {
      status: "REVOKED",
      network: candidate.blockchainNetwork,
      txHash: candidate.blockchainTxHash,
    };
  } else if (
    candidate.registrationStatus !== "confirmed" ||
    !candidate.blockchainNetwork ||
    !candidate.contractAddress
  ) {
    blockchain = {
      status: "UNCONFIRMED",
      network: candidate.blockchainNetwork,
      txHash: candidate.blockchainTxHash,
    };
  } else {
    try {
      const proof = await deps.getBlockchainProof(candidate.certificateId);
      const expected = `0x${candidate.certificateHash}`.toLowerCase();
      if (proof.revoked) {
        blockchain = {
          status: "REVOKED",
          network: candidate.blockchainNetwork,
          txHash: candidate.blockchainTxHash,
        };
      } else if (proof.fileHash.toLowerCase() === expected) {
        blockchain = {
          status: "CONFIRMED",
          network: candidate.blockchainNetwork,
          txHash: candidate.blockchainTxHash,
        };
      } else {
        blockchain = {
          status: "MISMATCH",
          network: candidate.blockchainNetwork,
          txHash: candidate.blockchainTxHash,
        };
      }
    } catch {
      blockchain = {
        status: "UNAVAILABLE",
        network: candidate.blockchainNetwork,
        txHash: candidate.blockchainTxHash,
      };
    }
  }

  return {
    checked: true,
    vcSignature,
    issuerIdentity: {
      status:
        candidate.issuerActive === true
          ? "ACTIVE"
          : candidate.issuerActive === false
            ? "INACTIVE"
            : "UNKNOWN",
      institutionName: candidate.institutionName,
    },
    certificateHash: {
      status: hashMatch ? "MATCH" : "MISMATCH",
      algorithm: "SHA-256",
    },
    blockchain,
    note: "Cryptographic checks apply to the trusted institutional record and remain independent of OCR or visual similarity.",
  };
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function collectOriginalQrHashes(
  candidate: OriginalCertificateCandidate | null,
  originalQrs: DetectedQrCode[],
): string[] {
  const set = new Set<string>();
  for (const qr of originalQrs) {
    if (qr.sha256_hash) set.add(qr.sha256_hash.toLowerCase());
  }
  if (candidate?.verificationUrl) {
    set.add(sha256Hex(candidate.verificationUrl.trim()).toLowerCase());
  }
  if (candidate?.certificateId) {
    set.add(sha256Hex(candidate.certificateId.trim().toUpperCase()).toLowerCase());
  }
  return [...set];
}

async function evaluateUploadedQrCodes(
  uploadedQrs: DetectedQrCode[],
  candidate: OriginalCertificateCandidate | null,
  originalQrs: DetectedQrCode[],
  deps: DocumentVerificationDependencies,
): Promise<QrVerificationSummary> {
  const originalQrHashes = collectOriginalQrHashes(candidate, originalQrs);
  const originalHashSet = new Set(originalQrHashes);

  if (!uploadedQrs || uploadedQrs.length === 0) {
    return {
      present: false,
      count: 0,
      overallStatus: "NOT_PRESENT",
      originalQrHashes,
      codes: [],
      summary: "No QR code was detected in the uploaded document.",
    };
  }

  const evaluations: QrCodeEvaluation[] = [];
  for (const qr of uploadedQrs) {
    const info = extractQrCertificateInfo(qr.data);
    const qrHash = (qr.sha256_hash || sha256Hex(qr.data)).toLowerCase();
    const matchesOriginalCertificateId =
      candidate && info.certificateId
        ? info.certificateId.toUpperCase() === candidate.certificateId.toUpperCase()
        : null;

    // Direct SHA-256 hash match against original QR codes or stored verificationUrl
    let matchesOriginalQrHash: boolean | null =
      originalHashSet.size > 0 ? originalHashSet.has(qrHash) : null;

    // Also accept canonical public credential URL match for the same certificateId
    if (
      matchesOriginalQrHash === false &&
      candidate &&
      info.certificateId &&
      matchesOriginalCertificateId === true &&
      !info.token
    ) {
      const normalized = qr.data.trim().toLowerCase();
      if (normalized.includes(`/credentials/${candidate.certificateId.toLowerCase()}`)) {
        matchesOriginalQrHash = true;
      }
    }

    let tokenSignatureValid: boolean | null = null;
    let tokenError: string | null = null;
    if (info.token) {
      try {
        const verified = await deps.verifyQrToken(
          info.token,
          info.requestedVerificationUrl ?? undefined,
        );
        if (
          candidate &&
          (verified.certificateId.toUpperCase() !== candidate.certificateId.toUpperCase() ||
            (candidate.issuerId !== null && verified.issuerId !== candidate.issuerId))
        ) {
          tokenSignatureValid = false;
          tokenError = "Signed QR token does not belong to the matched original certificate.";
        } else {
          tokenSignatureValid = true;
        }
      } catch (err) {
        tokenSignatureValid = false;
        tokenError =
          err instanceof Error
            ? err.message
            : "Signed QR token failed Ed25519 signature verification.";
      }
    }

    let status: QrCodeEvaluation["status"];
    if (tokenSignatureValid === false) {
      status = "INVALID_SIGNATURE";
    } else if (matchesOriginalCertificateId === false) {
      status = "CERT_ID_MISMATCH";
    } else if (candidate && matchesOriginalQrHash === false) {
      status = "HASH_MISMATCH";
    } else if (candidate && (matchesOriginalQrHash === true || tokenSignatureValid === true)) {
      status = "VALID_MATCH";
    } else if (tokenSignatureValid === true) {
      status = "VALID_NO_ORIGINAL";
    } else {
      status = "UNVERIFIED_EXTERNAL";
    }

    evaluations.push({
      pageNumber: qr.page_number,
      rawData: qr.data,
      sha256Hash: qrHash,
      extractedCertificateId: info.certificateId,
      hasSignedToken: Boolean(info.token),
      tokenSignatureValid,
      tokenError,
      matchesOriginalQrHash,
      matchesOriginalCertificateId,
      status,
    });
  }

  let overallStatus: QrVerificationSummary["overallStatus"];
  let summary: string;

  if (evaluations.some((e) => e.status === "INVALID_SIGNATURE")) {
    overallStatus = "INVALID";
    summary = "Embedded QR code contains an invalid or tampered cryptographic signature.";
  } else if (
    evaluations.some(
      (e) => e.status === "CERT_ID_MISMATCH" || e.status === "HASH_MISMATCH",
    )
  ) {
    overallStatus = "MISMATCH";
    summary =
      "Embedded QR code hash or certificate ID does not match the original institutional certificate.";
  } else if (evaluations.some((e) => e.status === "VALID_MATCH")) {
    overallStatus = "VALID_MATCH";
    summary =
      "Embedded QR code is valid and matches the original certificate QR hash/identifier.";
  } else {
    overallStatus = "VALID_UNMATCHED";
    summary =
      "QR code was detected, but could not be verified against an original certificate QR.";
  }

  return {
    present: true,
    count: evaluations.length,
    overallStatus,
    originalQrHashes,
    codes: evaluations,
    summary,
  };
}

function summarizeRecord(candidate: OriginalCertificateCandidate) {
  return {
    certificateId: candidate.certificateId,
    certificateNumber: candidate.certificateNumber,
    certificateType: candidate.certificateType,
    institutionName: candidate.institutionName,
    issueDate: candidate.issueDate,
    lifecycleStatus: candidate.status,
  };
}

export async function verifyUploadedDocumentWorkflow(
  input: DocumentVerificationInput,
  deps: DocumentVerificationDependencies = defaultDeps,
): Promise<DocumentVerificationReport> {
  const startedAt = Date.now();
  const processedAt = new Date().toISOString();

  // Step 1-2: Validate magic bytes (never trust declared MIME alone)
  const detected = detectVerificationDocumentType(input.fileBuffer);
  if (!detected) {
    return {
      status: "PROCESSING_FAILED",
      reasons: [
        "Unsupported or corrupted file format. Only PDF, PNG, JPG, and JPEG documents are accepted.",
      ],
      disclaimer: REPORT_DISCLAIMER,
      matchedBy: [],
      uploadedDocument: null,
      originalRecord: null,
      originalDocument: null,
      comparison: null,
      cryptographicVerification: null,
      pdfHashComparison: null,
      qrAnalysis: null,
      forensicAnalysis: null,
      academicConsistency: null,
      templateComparison: null,
      authenticityAssessment: null,
      audit: {
        processedAt,
        processingMs: Date.now() - startedAt,
        extractor: null,
      },
    };
  }

  const uploadedSha256 = createHash("sha256")
    .update(input.fileBuffer)
    .digest("hex");

  // Step 3-4: Send uploaded document to Python OCR microservice
  let uploadedAnalysis: OcrAnalysisResponse;
  try {
    uploadedAnalysis = await deps.ocrClient.analyzeDocument(
      input.fileBuffer,
      input.filename || `uploaded.${detected.extension}`,
      detected.mimeType,
      input.langHint ? { lang: input.langHint } : undefined,
    );
  } catch (error) {
    const message =
      error instanceof OcrServiceError
        ? error.message
        : "Uploaded document OCR processing failed.";
    return {
      status: "PROCESSING_FAILED",
      reasons: [message],
      disclaimer: REPORT_DISCLAIMER,
      matchedBy: [],
      uploadedDocument: null,
      originalRecord: null,
      originalDocument: null,
      comparison: null,
      cryptographicVerification: null,
      pdfHashComparison: null,
      qrAnalysis: null,
      forensicAnalysis: null,
      academicConsistency: null,
      templateComparison: null,
      authenticityAssessment: null,
      audit: {
        processedAt,
        processingMs: Date.now() - startedAt,
        extractor: null,
      },
    };
  }

  const uploadedQrs = uploadedAnalysis.qr_codes ?? [];
  const uploadedForensics = uploadedAnalysis.forensics ?? null;
  const academicConsistency = runAcademicConsistencyChecks(
    uploadedAnalysis.extraction,
  );

  // Use QR-decoded certificateId as an extra lookup hint if OCR/user didn't supply one
  let effectiveHints = input.hints;
  if (!effectiveHints?.certificateId) {
    for (const qr of uploadedQrs) {
      const info = extractQrCertificateInfo(qr.data);
      if (info.certificateId) {
        effectiveHints = { ...effectiveHints, certificateId: info.certificateId };
        break;
      }
    }
  }

  const uploadedSummary = {
    sha256: uploadedSha256,
    format: uploadedAnalysis.document.format,
    pageCount: uploadedAnalysis.document.page_count,
    averageConfidence: uploadedAnalysis.average_confidence,
    extraction: uploadedAnalysis.extraction,
    warnings: uploadedAnalysis.warnings,
  };

  // Step 5-6: Locate & retrieve trusted original certificate from institutional records
  const lookup = await deps.lookupOriginal(
    uploadedAnalysis.extraction,
    effectiveHints,
  );

  if (lookup.status === "NOT_FOUND") {
    const qrAnalysis = await evaluateUploadedQrCodes(
      uploadedQrs,
      null,
      [],
      deps,
    );
    const pdfHashComparison: PdfHashComparison = {
      uploadedSha256,
      originalSha256: null,
      exactMatch: null,
      status: "ORIGINAL_UNAVAILABLE",
      note: "No matching institutional certificate record was found.",
    };
    const authenticityAssessment = computeAuthenticityAssessment({
      pdfHash: pdfHashComparison,
      qr: qrAnalysis,
      crypto: null,
      comparison: null,
      forensics: uploadedForensics,
      academicConsistency,
      recordStatus: null,
      originalFound: false,
    });
    return {
      status: "ORIGINAL_NOT_FOUND",
      reasons: [lookup.reason],
      disclaimer: REPORT_DISCLAIMER,
      matchedBy: lookup.matchedBy,
      uploadedDocument: uploadedSummary,
      originalRecord: null,
      originalDocument: null,
      comparison: null,
      cryptographicVerification: null,
      pdfHashComparison,
      qrAnalysis,
      forensicAnalysis: uploadedForensics,
      academicConsistency,
      templateComparison: null,
      authenticityAssessment,
      audit: {
        processedAt,
        processingMs: Date.now() - startedAt,
        extractor: uploadedAnalysis.extractor,
      },
    };
  }

  if (lookup.status === "AMBIGUOUS") {
    const qrAnalysis = await evaluateUploadedQrCodes(
      uploadedQrs,
      null,
      [],
      deps,
    );
    const pdfHashComparison: PdfHashComparison = {
      uploadedSha256,
      originalSha256: null,
      exactMatch: null,
      status: "ORIGINAL_UNAVAILABLE",
      note: "Multiple candidate records matched; disambiguate before comparing PDF hashes.",
    };
    const authenticityAssessment = computeAuthenticityAssessment({
      pdfHash: pdfHashComparison,
      qr: qrAnalysis,
      crypto: null,
      comparison: null,
      forensics: uploadedForensics,
      academicConsistency,
      recordStatus: null,
      originalFound: false,
    });
    return {
      status: "MANUAL_REVIEW",
      reasons: [lookup.reason],
      disclaimer: REPORT_DISCLAIMER,
      matchedBy: lookup.matchedBy,
      uploadedDocument: uploadedSummary,
      originalRecord: null,
      originalDocument: null,
      comparison: null,
      ambiguousMatches: {
        count: lookup.matchCount,
        candidates: lookup.candidates,
      },
      cryptographicVerification: null,
      pdfHashComparison,
      qrAnalysis,
      forensicAnalysis: uploadedForensics,
      academicConsistency,
      templateComparison: null,
      authenticityAssessment,
      audit: {
        processedAt,
        processingMs: Date.now() - startedAt,
        extractor: uploadedAnalysis.extractor,
      },
    };
  }

  if (lookup.status === "FILE_UNAVAILABLE") {
    const qrAnalysis = await evaluateUploadedQrCodes(
      uploadedQrs,
      lookup.candidate,
      [],
      deps,
    );
    const exactMatch =
      uploadedSha256.toLowerCase() === lookup.candidate.certificateHash.toLowerCase();
    const pdfHashComparison: PdfHashComparison = {
      uploadedSha256,
      originalSha256: lookup.candidate.certificateHash,
      exactMatch,
      status: exactMatch ? "EXACT_MATCH" : "DIFFERENT",
      note: exactMatch
        ? "Uploaded PDF SHA-256 matches the institutional DB hash even though the stored file could not be read."
        : "Stored PDF file is unavailable and uploaded SHA-256 differs from the recorded hash.",
    };
    const authenticityAssessment = computeAuthenticityAssessment({
      pdfHash: pdfHashComparison,
      qr: qrAnalysis,
      crypto: null,
      comparison: null,
      forensics: uploadedForensics,
      academicConsistency,
      recordStatus: lookup.candidate.status,
      originalFound: true,
    });
    return {
      status: "ORIGINAL_FILE_UNAVAILABLE",
      reasons: [lookup.reason],
      disclaimer: REPORT_DISCLAIMER,
      matchedBy: lookup.matchedBy,
      uploadedDocument: uploadedSummary,
      originalRecord: summarizeRecord(lookup.candidate),
      originalDocument: null,
      comparison: null,
      cryptographicVerification: null,
      pdfHashComparison,
      qrAnalysis,
      forensicAnalysis: uploadedForensics,
      academicConsistency,
      templateComparison: null,
      authenticityAssessment,
      audit: {
        processedAt,
        processingMs: Date.now() - startedAt,
        extractor: uploadedAnalysis.extractor,
      },
    };
  }

  // Exact byte-level PDF SHA-256 comparison against trusted institutional certificate
  const exactHashMatch =
    uploadedSha256.toLowerCase() === lookup.candidate.certificateHash.toLowerCase();
  const pdfHashComparison: PdfHashComparison = {
    uploadedSha256,
    originalSha256: lookup.candidate.certificateHash,
    exactMatch: exactHashMatch,
    status: exactHashMatch ? "EXACT_MATCH" : "DIFFERENT",
    note: exactHashMatch
      ? "Uploaded PDF is bit-for-bit identical to the trusted original certificate PDF."
      : "Uploaded file bytes differ from the original stored PDF (expected for scans, compression, or modifications).",
  };

  // Step 7-8: Run the SAME Python OCR extraction pipeline on the trusted original PDF
  const originalDetected =
    detectVerificationDocumentType(lookup.originalPdf) ?? {
      mimeType: "application/pdf" as const,
      extension: "pdf" as const,
    };

  let originalAnalysis: OcrAnalysisResponse;
  try {
    originalAnalysis = await deps.ocrClient.analyzeDocument(
      lookup.originalPdf,
      `${lookup.candidate.certificateId}.${originalDetected.extension}`,
      originalDetected.mimeType,
    );
  } catch (error) {
    const message =
      error instanceof OcrServiceError
        ? error.message
        : "Original certificate OCR processing failed.";
    return {
      status: "PROCESSING_FAILED",
      reasons: [message],
      disclaimer: REPORT_DISCLAIMER,
      matchedBy: lookup.matchedBy,
      uploadedDocument: uploadedSummary,
      originalRecord: summarizeRecord(lookup.candidate),
      originalDocument: null,
      comparison: null,
      cryptographicVerification: null,
      pdfHashComparison,
      qrAnalysis: null,
      forensicAnalysis: uploadedForensics,
      academicConsistency,
      templateComparison: null,
      authenticityAssessment: null,
      audit: {
        processedAt,
        processingMs: Date.now() - startedAt,
        extractor: uploadedAnalysis.extractor,
      },
    };
  }

  // Step 9-10: Compare structured fields + visual document alignment/SSIM
  let comparison: ComparisonResponse;
  try {
    comparison = await deps.ocrClient.compareDocuments({
      uploadedExtraction: uploadedAnalysis.extraction,
      originalExtraction: originalAnalysis.extraction,
      uploadedFile: {
        content: input.fileBuffer,
        filename: input.filename || `uploaded.${detected.extension}`,
        mimeType: detected.mimeType,
      },
      originalFile: {
        content: lookup.originalPdf,
        filename: `${lookup.candidate.certificateId}.${originalDetected.extension}`,
        mimeType: originalDetected.mimeType,
      },
      includeDiffMap: Boolean(input.includeDiffMap),
    });
  } catch (error) {
    const message =
      error instanceof OcrServiceError
        ? error.message
        : "Document comparison failed.";
    return {
      status: "PROCESSING_FAILED",
      reasons: [message],
      disclaimer: REPORT_DISCLAIMER,
      matchedBy: lookup.matchedBy,
      uploadedDocument: uploadedSummary,
      originalRecord: summarizeRecord(lookup.candidate),
      originalDocument: {
        format: originalAnalysis.document.format,
        pageCount: originalAnalysis.document.page_count,
        averageConfidence: originalAnalysis.average_confidence,
        extraction: originalAnalysis.extraction,
        warnings: originalAnalysis.warnings,
      },
      comparison: null,
      cryptographicVerification: null,
      pdfHashComparison,
      qrAnalysis: null,
      forensicAnalysis: uploadedForensics,
      academicConsistency,
      templateComparison: null,
      authenticityAssessment: null,
      audit: {
        processedAt,
        processingMs: Date.now() - startedAt,
        extractor: uploadedAnalysis.extractor,
      },
    };
  }

  // Step 11: Evaluate embedded QR codes (validity + hash match), template layout, crypto checks, and risk score
  let templateComparison: TemplateComparisonResult | null = null;
  if (lookup.candidate.templateLayout && deps.ocrClient.compareTemplate) {
    try {
      templateComparison = await deps.ocrClient.compareTemplate({
        templateLayout: lookup.candidate.templateLayout,
        uploadedPages: uploadedAnalysis.pages as unknown as Array<Record<string, unknown>>,
      });
    } catch {
      templateComparison = null;
    }
  }

  const qrAnalysis = await evaluateUploadedQrCodes(
    uploadedQrs,
    lookup.candidate,
    originalAnalysis.qr_codes ?? [],
    deps,
  );

  const crypto = await runCryptographicChecks(
    lookup.candidate,
    lookup.originalPdf,
    deps,
  );

  const evaluation = evaluateVerificationState({
    comparison,
    crypto,
    recordStatus: lookup.candidate.status,
  });

  if (
    qrAnalysis.overallStatus === "INVALID" ||
    qrAnalysis.overallStatus === "MISMATCH"
  ) {
    if (!evaluation.reasons.includes(qrAnalysis.summary)) {
      evaluation.reasons.unshift(qrAnalysis.summary);
    }
    if (evaluation.state === "VERIFIED_MATCH") {
      evaluation.state = "MISMATCH";
    }
  }

  if (academicConsistency.violations > 0) {
    evaluation.reasons.push(
      `Academic consistency check detected ${academicConsistency.violations} violation(s).`,
    );
  }

  const authenticityAssessment = computeAuthenticityAssessment({
    pdfHash: pdfHashComparison,
    qr: qrAnalysis,
    crypto,
    comparison,
    forensics: uploadedForensics,
    academicConsistency,
    templateComparison,
    recordStatus: lookup.candidate.status,
    originalFound: true,
  });

  // Record auditable verification event without breaking verification if DB is unavailable (e.g., unit tests)
  try {
    await db.insert(certificateAuditLogs).values({
      certificateRowId: lookup.candidate.id,
      action: "certificate.document_verified",
      metadata: {
        status: evaluation.state,
        outcome: authenticityAssessment.overallOutcome,
        authenticityScore: authenticityAssessment.authenticityScore,
        riskScore: authenticityAssessment.riskScore,
        pdfHashStatus: pdfHashComparison.status,
        qrStatus: qrAnalysis.overallStatus,
        consistencyStatus: academicConsistency.overallStatus,
        digitalSigStatus: uploadedForensics?.digital_signature_overall_status ?? "UNSIGNED",
      },
    });
  } catch {
    // Non-blocking audit write
  }

  // Step 12: Structured verification report
  return {
    status: evaluation.state,
    reasons: evaluation.reasons,
    disclaimer: REPORT_DISCLAIMER,
    matchedBy: lookup.matchedBy,
    uploadedDocument: uploadedSummary,
    originalRecord: summarizeRecord(lookup.candidate),
    originalDocument: {
      format: originalAnalysis.document.format,
      pageCount: originalAnalysis.document.page_count,
      averageConfidence: originalAnalysis.average_confidence,
      extraction: originalAnalysis.extraction,
      warnings: originalAnalysis.warnings,
    },
    comparison,
    cryptographicVerification: crypto,
    pdfHashComparison,
    qrAnalysis,
    forensicAnalysis: uploadedForensics,
    academicConsistency,
    templateComparison,
    authenticityAssessment,
    audit: {
      processedAt,
      processingMs: Date.now() - startedAt,
      extractor: uploadedAnalysis.extractor,
    },
  };
}

