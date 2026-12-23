import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import {
  buildLookupIdentifiers,
  selectMatchingCandidate,
  type OriginalCertificateCandidate,
} from "./original-certificate-lookup.service.js";
import {
  OcrServiceError,
  type AcademicExtraction,
  type ComparisonResponse,
  type OcrAnalysisResponse,
  type OcrServiceClient,
} from "./ocr.service.js";
import {
  detectVerificationDocumentType,
  verifyUploadedDocumentWorkflow,
  type DocumentVerificationDependencies,
} from "./document-verification.service.js";

function emptyExtraction(): AcademicExtraction {
  const nil = { value: null, confidence: null };
  return {
    student_name: { ...nil },
    prn: { ...nil },
    institution_name: { ...nil },
    university_name: { ...nil },
    course: { ...nil },
    department: { ...nil },
    semester: { ...nil },
    examination_name: { ...nil },
    academic_year: { ...nil },
    issue_date: { ...nil },
    certificate_number: { ...nil },
    certificate_id: { ...nil },
    certificate_type: { ...nil },
    subjects: [],
    total_marks: { ...nil },
    max_total_marks: { ...nil },
    percentage: { ...nil },
    sgpa: { ...nil },
    cgpa: { ...nil },
    result_status: { ...nil },
    authorized_signatory: { ...nil },
  };
}

function sampleExtraction(overrides?: Partial<AcademicExtraction>): AcademicExtraction {
  return {
    ...emptyExtraction(),
    student_name: { value: "Rahul Sharma", confidence: 0.98 },
    prn: { value: "PRN2026001", confidence: 0.97 },
    institution_name: { value: "ABC College of Engineering", confidence: 0.96 },
    course: { value: "B.Tech Computer Engineering", confidence: 0.95 },
    semester: { value: 6, confidence: 0.98 },
    academic_year: { value: "2025-2026", confidence: 0.97 },
    issue_date: { value: "2026-06-15", confidence: 0.99 },
    certificate_number: { value: "CERT-2026-1001", confidence: 0.98 },
    certificate_id: { value: "CV-2026-ABCD1234", confidence: 0.99 },
    cgpa: { value: 8.45, confidence: 0.98 },
    ...overrides,
  };
}

const SAMPLE_PDF = Buffer.from("%PDF-1.4\n% synthetic cert bytes\n%%EOF\n");
const SAMPLE_HASH = createHash("sha256").update(SAMPLE_PDF).digest("hex");

function sampleCandidate(
  overrides?: Partial<OriginalCertificateCandidate>,
): OriginalCertificateCandidate {
  return {
    id: 1,
    certificateId: "CV-2026-ABCD1234",
    certificateNumber: "CERT-2026-1001",
    certificateType: "degree",
    title: "Bachelor of Technology",
    course: "B.Tech Computer Engineering",
    grade: "8.45",
    studentName: "Rahul Sharma",
    issueDate: "2026-06-15",
    expiryDate: null,
    status: "issued",
    storageKey: "certificates/CV-2026-ABCD1234.pdf",
    fileMimeType: "application/pdf",
    certificateHash: SAMPLE_HASH,
    issuerId: 10,
    institutionName: "ABC College of Engineering",
    issuerActive: true,
    recipientReference: "PRN2026001",
    academicDetails: { semester: 6, academicYear: "2025-2026" },
    verificationUrl: "http://localhost:5000/api/verification/CV-2026-ABCD1234?token=valid-tok",
    blockchainNetwork: "polygon-amoy",
    blockchainTxHash: "0xabc123",
    contractAddress: "0xcontract",
    registrationStatus: "confirmed",
    credentialJson: { id: "urn:uuid:123" },
    credentialDigest: "digest123",
    proofKeyId: "did:key:z6MkTest#z6MkTest",
    ...overrides,
  };
}

function makeOcrAnalysis(extraction: AcademicExtraction): OcrAnalysisResponse {
  return {
    success: true,
    document: { format: "pdf", page_count: 1 },
    extraction,
    raw_text: "synthetic text",
    average_confidence: 0.97,
    pages: [],
    warnings: [],
    extractor: "rule_based_v1",
    processing_ms: 42,
  };
}

function makeComparison(overrides?: Partial<ComparisonResponse>): ComparisonResponse {
  return {
    comparison_status: "COMPLETED",
    field_results: {
      student_name: { uploaded: "Rahul Sharma", original: "Rahul Sharma", status: "MATCH" },
      prn: { uploaded: "PRN2026001", original: "PRN2026001", status: "MATCH" },
      cgpa: { uploaded: 8.45, original: 8.45, status: "MATCH" },
      issue_date: { uploaded: "2026-06-15", original: "2026-06-15", status: "MATCH" },
    },
    subject_results: [],
    summary: { MATCH: 4, MISMATCH: 0, INCONCLUSIVE: 0, NOT_AVAILABLE: 0 },
    visual_analysis: {
      status: "COMPLETED",
      overall_ssim_score: 0.99,
      uploaded_page_count: 1,
      original_page_count: 1,
      pages: [],
      suspicious_regions: [],
      warnings: [],
    },
    warnings: [],
    ...overrides,
  };
}

function makeDeps(
  overrides?: Partial<DocumentVerificationDependencies>,
): DocumentVerificationDependencies {
  let analyzeCalls = 0;
  const ocrClient: OcrServiceClient = {
    async checkHealth() {
      return {
        status: "ok",
        service: "test",
        version: "1.0.0",
        ocr_engine: {
          enabled: true,
          initialized: true,
          model_available: true,
          provider: "paddleocr",
        },
      };
    },
    async analyzeDocument() {
      analyzeCalls += 1;
      return makeOcrAnalysis(sampleExtraction());
    },
    async compareDocuments() {
      return makeComparison();
    },
  };

  return {
    ocrClient,
    async lookupOriginal() {
      return {
        status: "FOUND",
        matchedBy: ["certificate_id"],
        candidate: sampleCandidate(),
        originalPdf: SAMPLE_PDF,
      };
    },
    async verifyW3cCredential() {
      return true;
    },
    async getBlockchainProof() {
      return { fileHash: `0x${SAMPLE_HASH}`, revoked: false };
    },
    async verifyQrToken(token: string) {
      if (token === "invalid-tok") {
        throw new Error("Certificate QR token signature is invalid.");
      }
      return { certificateId: "CV-2026-ABCD1234", issuerId: 10 };
    },
    ...overrides,
  };
}

describe("document type detection", () => {
  it("accepts PDF, PNG, and JPEG by magic bytes and rejects unsupported files", () => {
    assert.deepEqual(detectVerificationDocumentType(SAMPLE_PDF), {
      mimeType: "application/pdf",
      extension: "pdf",
    });
    assert.deepEqual(
      detectVerificationDocumentType(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0])),
      { mimeType: "image/png", extension: "png" },
    );
    assert.deepEqual(
      detectVerificationDocumentType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0])),
      { mimeType: "image/jpeg", extension: "jpg" },
    );
    assert.equal(
      detectVerificationDocumentType(Buffer.from("MZ\x90\x00not a pdf")),
      null,
    );
  });
});

describe("original certificate identifier matching", () => {
  it("refuses to match using student name alone", () => {
    const extraction = emptyExtraction();
    extraction.student_name = { value: "Rahul Sharma", confidence: 0.99 };
    const identifiers = buildLookupIdentifiers(extraction);
    const result = selectMatchingCandidate([sampleCandidate()], identifiers);
    assert.equal(result.kind, "not_found");
  });

  it("handles multiple matching records as ambiguous instead of picking arbitrarily", () => {
    const extraction = emptyExtraction();
    extraction.prn = { value: "PRN2026001", confidence: 0.98 };
    const first = sampleCandidate({
      id: 1,
      certificateId: "CV-2026-0001",
      certificateNumber: "NUM-1",
      academicDetails: { semester: 6 },
    });
    const second = sampleCandidate({
      id: 2,
      certificateId: "CV-2026-0002",
      certificateNumber: "NUM-2",
      academicDetails: { semester: 6 },
    });
    const identifiers = buildLookupIdentifiers(extraction);
    const result = selectMatchingCandidate([first, second], identifiers);
    assert.equal(result.kind, "ambiguous");
    if (result.kind === "ambiguous") {
      assert.equal(result.candidates.length, 2);
    }
  });

  it("disambiguates multiple records by semester when provided", () => {
    const extraction = emptyExtraction();
    extraction.prn = { value: "PRN2026001", confidence: 0.98 };
    extraction.semester = { value: 6, confidence: 0.97 };
    const sem5 = sampleCandidate({
      id: 1,
      certificateId: "CV-2026-SEM5",
      academicDetails: { semester: 5 },
    });
    const sem6 = sampleCandidate({
      id: 2,
      certificateId: "CV-2026-SEM6",
      academicDetails: { semester: 6 },
    });
    const result = selectMatchingCandidate(
      [sem5, sem6],
      buildLookupIdentifiers(extraction),
    );
    assert.equal(result.kind, "found");
    if (result.kind === "found") {
      assert.equal(result.candidate.certificateId, "CV-2026-SEM6");
    }
  });
});

describe("document-to-original verification workflow", () => {
  it("returns VERIFIED_MATCH when uploaded and original match and crypto passes", async () => {
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: SAMPLE_PDF, filename: "cert.pdf" },
      makeDeps(),
    );
    assert.equal(report.status, "VERIFIED_MATCH");
    assert.equal(report.cryptographicVerification?.vcSignature.status, "VALID");
    assert.equal(report.cryptographicVerification?.blockchain.status, "CONFIRMED");
  });

  it("returns MISMATCH on critical field tampering (CGPA/name/PRN/issue date/marks)", async () => {
    const deps = makeDeps({
      ocrClient: {
        ...makeDeps().ocrClient,
        async compareDocuments() {
          return makeComparison({
            field_results: {
              student_name: { uploaded: "Rahul Sharma", original: "Rahul Sharma", status: "MATCH" },
              cgpa: { uploaded: 9.45, original: 8.45, status: "MISMATCH" },
            },
            summary: { MATCH: 1, MISMATCH: 1, INCONCLUSIVE: 0, NOT_AVAILABLE: 0 },
          });
        },
      },
    });
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: SAMPLE_PDF, filename: "tampered.pdf" },
      deps,
    );
    assert.equal(report.status, "MISMATCH");
    assert.ok(report.reasons.some((reason) => reason.includes("cgpa")));
  });

  it("returns MANUAL_REVIEW (not FRAUDULENT) for visual anomalies without field mismatch", async () => {
    const deps = makeDeps({
      ocrClient: {
        ...makeDeps().ocrClient,
        async compareDocuments() {
          return makeComparison({
            visual_analysis: {
              status: "COMPLETED",
              overall_ssim_score: 0.78,
              uploaded_page_count: 1,
              original_page_count: 1,
              pages: [],
              suspicious_regions: [
                {
                  page_number: 1,
                  bbox: [100, 200, 180, 40],
                  normalized_bbox: [0.1, 0.2, 0.2, 0.05],
                  area_ratio: 0.01,
                  mean_diff: 0.62,
                  severity: "high",
                },
              ],
              warnings: [],
            },
          });
        },
      },
    });
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: SAMPLE_PDF, filename: "scanned.pdf" },
      deps,
    );
    assert.equal(report.status, "MANUAL_REVIEW");
  });

  it("returns ORIGINAL_NOT_FOUND when no institutional record matches", async () => {
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: SAMPLE_PDF, filename: "unknown.pdf" },
      makeDeps({
        async lookupOriginal() {
          return {
            status: "NOT_FOUND",
            matchedBy: [],
            reason: "No matching record.",
          };
        },
      }),
    );
    assert.equal(report.status, "ORIGINAL_NOT_FOUND");
  });

  it("returns MANUAL_REVIEW when lookup returns ambiguous records", async () => {
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: SAMPLE_PDF, filename: "ambiguous.pdf" },
      makeDeps({
        async lookupOriginal() {
          return {
            status: "AMBIGUOUS",
            matchedBy: ["prn"],
            matchCount: 2,
            candidates: [
              {
                certificateId: "CV-2026-1",
                certificateNumber: "N1",
                certificateType: "degree",
                institutionName: "ABC",
                issueDate: "2026-06-15",
              },
              {
                certificateId: "CV-2026-2",
                certificateNumber: "N2",
                certificateType: "degree",
                institutionName: "ABC",
                issueDate: "2026-06-15",
              },
            ],
            reason: "Multiple matching records.",
          };
        },
      }),
    );
    assert.equal(report.status, "MANUAL_REVIEW");
    assert.equal(report.ambiguousMatches?.count, 2);
  });

  it("returns ORIGINAL_FILE_UNAVAILABLE when record exists but PDF cannot be retrieved", async () => {
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: SAMPLE_PDF, filename: "missing-pdf.pdf" },
      makeDeps({
        async lookupOriginal() {
          return {
            status: "FILE_UNAVAILABLE",
            matchedBy: ["certificate_id"],
            candidate: sampleCandidate({ storageKey: null }),
            reason: "Original PDF unavailable.",
          };
        },
      }),
    );
    assert.equal(report.status, "ORIGINAL_FILE_UNAVAILABLE");
    assert.equal(report.originalRecord?.certificateId, "CV-2026-ABCD1234");
  });

  it("returns PROCESSING_FAILED when the Python OCR service is unavailable", async () => {
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: SAMPLE_PDF, filename: "cert.pdf" },
      makeDeps({
        ocrClient: {
          ...makeDeps().ocrClient,
          async analyzeDocument() {
            throw new OcrServiceError(
              "The OCR verification service is currently unavailable.",
              503,
              "OCR_SERVICE_UNAVAILABLE",
            );
          },
        },
      }),
    );
    assert.equal(report.status, "PROCESSING_FAILED");
  });

  it("returns PROCESSING_FAILED for invalid file uploads without calling OCR", async () => {
    let called = false;
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: Buffer.from("not a valid document"), filename: "evil.exe" },
      makeDeps({
        ocrClient: {
          ...makeDeps().ocrClient,
          async analyzeDocument() {
            called = true;
            return makeOcrAnalysis(sampleExtraction());
          },
        },
      }),
    );
    assert.equal(report.status, "PROCESSING_FAILED");
    assert.equal(called, false);
  });

  it("keeps cryptographic verification independent when blockchain is unavailable", async () => {
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: SAMPLE_PDF, filename: "cert.pdf" },
      makeDeps({
        async getBlockchainProof() {
          throw new Error("RPC down");
        },
      }),
    );
    assert.equal(report.status, "VERIFIED_MATCH");
    assert.equal(report.cryptographicVerification?.vcSignature.status, "VALID");
    assert.equal(report.cryptographicVerification?.blockchain.status, "UNAVAILABLE");
    assert.equal(report.authenticityAssessment?.verdict, "AUTHENTIC");
  });

  it("scores bit-for-bit SHA-256 match with valid QR hash as AUTHENTIC (100/100)", async () => {
    const qrData = "http://localhost:5000/api/verification/CV-2026-ABCD1234?token=valid-tok";
    const qrHash = createHash("sha256").update(qrData).digest("hex");
    const deps = makeDeps({
      ocrClient: {
        ...makeDeps().ocrClient,
        async analyzeDocument() {
          return {
            ...makeOcrAnalysis(sampleExtraction()),
            qr_codes: [{ page_number: 1, data: qrData, sha256_hash: qrHash, bbox: [] }],
          };
        },
      },
    });
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: SAMPLE_PDF, filename: "exact.pdf" },
      deps,
    );
    assert.equal(report.pdfHashComparison?.status, "EXACT_MATCH");
    assert.equal(report.qrAnalysis?.overallStatus, "VALID_MATCH");
    assert.equal(report.authenticityAssessment?.authenticityScore, 100);
    assert.equal(report.authenticityAssessment?.riskScore, 0);
    assert.equal(report.authenticityAssessment?.verdict, "AUTHENTIC");
  });

  it("detects invalid signed QR token and flags high fraud risk", async () => {
    const modifiedPdf = Buffer.from("%PDF-1.4\n% modified bytes\n%%EOF\n");
    const badQrData = "http://localhost:5000/api/verification/CV-2026-ABCD1234?token=invalid-tok";
    const badQrHash = createHash("sha256").update(badQrData).digest("hex");
    const deps = makeDeps({
      ocrClient: {
        ...makeDeps().ocrClient,
        async analyzeDocument() {
          return {
            ...makeOcrAnalysis(sampleExtraction()),
            qr_codes: [{ page_number: 1, data: badQrData, sha256_hash: badQrHash, bbox: [] }],
          };
        },
      },
    });
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: modifiedPdf, filename: "fake-qr.pdf" },
      deps,
    );
    assert.equal(report.status, "MISMATCH");
    assert.equal(report.qrAnalysis?.overallStatus, "INVALID");
    assert.ok((report.authenticityAssessment?.riskScore ?? 0) >= 65);
  });

  it("penalizes PDF metadata editing tools and incremental updates in forensic score", async () => {
    const modifiedPdf = Buffer.from("%PDF-1.4\n% resaved bytes\n%%EOF\n");
    const deps = makeDeps({
      ocrClient: {
        ...makeDeps().ocrClient,
        async analyzeDocument() {
          return {
            ...makeOcrAnalysis(sampleExtraction()),
            forensics: {
              document_kind: "pdf",
              suspicious_producer_detected: true,
              suspicious_producer_match: "photoshop",
              modified_after_creation: true,
              eof_marker_count: 3,
              has_incremental_updates: true,
              annotation_count: 1,
              overlay_annotation_count: 1,
              embedded_font_count: 2,
              embedded_image_count: 1,
              digital_signatures_present: false,
              digital_signatures: [],
              ela_anomaly_detected: false,
              flags: ["Editing software detected"],
            },
          };
        },
      },
    });
    const report = await verifyUploadedDocumentWorkflow(
      { fileBuffer: modifiedPdf, filename: "edited.pdf" },
      deps,
    );
    const forensicFactor = report.authenticityAssessment?.factors.find(
      (f) => f.key === "document_forensics",
    );
    assert.equal(forensicFactor?.status, "FAIL");
    assert.ok((report.authenticityAssessment?.riskScore ?? 0) > 20);
  });
});

