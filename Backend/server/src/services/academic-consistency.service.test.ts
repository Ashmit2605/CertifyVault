import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runAcademicConsistencyChecks } from "./academic-consistency.service.js";
import {
  computeAuthenticityAssessment,
  buildNotPresentQrSummary,
} from "./fraud-scoring.service.js";
import type { AcademicExtraction } from "./ocr.service.js";

function baseExtraction(overrides?: Partial<AcademicExtraction>): AcademicExtraction {
  const nil = { value: null, confidence: null };
  return {
    student_name: { value: "Rahul Sharma", confidence: 0.98 },
    prn: { value: "PRN123", confidence: 0.98 },
    institution_name: { value: "ABC College", confidence: 0.98 },
    university_name: { ...nil },
    course: { value: "B.Tech CS", confidence: 0.97 },
    department: { ...nil },
    semester: { value: 6, confidence: 0.98 },
    examination_name: { ...nil },
    academic_year: { value: "2025-2026", confidence: 0.98 },
    issue_date: { value: "2026-06-15", confidence: 0.98 },
    certificate_number: { ...nil },
    certificate_id: { ...nil },
    certificate_type: { ...nil },
    subjects: [
      { subject_code: "CS601", subject_name: "OS", marks_obtained: 85, max_marks: 100, credits: 4, grade: "A", confidence: 0.98 },
      { subject_code: "CS602", subject_name: "CN", marks_obtained: 75, max_marks: 100, credits: 4, grade: "B", confidence: 0.98 },
    ],
    total_marks: { value: 160, confidence: 0.98 },
    max_total_marks: { value: 200, confidence: 0.98 },
    percentage: { value: 80.0, confidence: 0.98 },
    sgpa: { value: 8.5, confidence: 0.98 },
    cgpa: { value: 8.2, confidence: 0.98 },
    result_status: { value: "PASS", confidence: 0.98 },
    authorized_signatory: { ...nil },
    ...overrides,
  };
}

describe("academic consistency engine", () => {
  it("passes consistent arithmetic, percentage, and date checks", () => {
    const report = runAcademicConsistencyChecks(baseExtraction(), {
      now: new Date("2026-07-01T00:00:00Z"),
    });
    assert.equal(report.overallStatus, "CONSISTENT");
    assert.equal(report.violations, 0);
    assert.ok(report.passed >= 5);
  });

  it("detects subject sum mismatch and percentage error", () => {
    const report = runAcademicConsistencyChecks(
      baseExtraction({
        total_marks: { value: 185, confidence: 0.98 },
        percentage: { value: 70.0, confidence: 0.98 },
      }),
      { now: new Date("2026-07-01T00:00:00Z") },
    );
    assert.equal(report.overallStatus, "VIOLATIONS_FOUND");
    assert.equal(
      report.checks.find((c) => c.key === "subject_sum_vs_total")?.status,
      "VIOLATION",
    );
    assert.equal(
      report.checks.find((c) => c.key === "percentage_calculation")?.status,
      "VIOLATION",
    );
  });

  it("returns INCONCLUSIVE instead of VIOLATION when OCR confidence is low", () => {
    const report = runAcademicConsistencyChecks(
      baseExtraction({
        total_marks: { value: 175, confidence: 0.40 },
      }),
      { now: new Date("2026-07-01T00:00:00Z") },
    );
    assert.equal(
      report.checks.find((c) => c.key === "subject_sum_vs_total")?.status,
      "INCONCLUSIVE",
    );
    assert.equal(report.violations, 0);
  });

  it("validates institution-specific grade bands and credit-weighted SGPA when configured", () => {
    const profile = {
      name: "test_university",
      gpaScale: 10,
      percentageTolerance: 0.5,
      marksTotalTolerance: 0.5,
      gpaTolerance: 0.1,
      gradeBands: [
        { grade: "A", minPercentage: 80, maxPercentage: 100, gradePoint: 9 },
        { grade: "B", minPercentage: 70, maxPercentage: 79.99, gradePoint: 8 },
      ],
    };
    const report = runAcademicConsistencyChecks(baseExtraction(), {
      profile,
      now: new Date("2026-07-01T00:00:00Z"),
    });
    assert.equal(
      report.checks.find((c) => c.key === "sgpa_validation")?.status,
      "PASS",
    );
    assert.equal(
      report.checks.find((c) => c.key === "grade_marks_consistency")?.status,
      "PASS",
    );
  });

  it("flags future issue dates as violations", () => {
    const report = runAcademicConsistencyChecks(
      baseExtraction({ issue_date: { value: "2028-01-01", confidence: 0.99 } }),
      { now: new Date("2026-07-01T00:00:00Z") },
    );
    assert.equal(
      report.checks.find((c) => c.key === "issue_date_validity")?.status,
      "VIOLATION",
    );
  });
});

describe("risk scoring invariants", () => {
  it("never allows high hash/OCR match to override invalid W3C signature or inactive issuer", () => {
    const assessment = computeAuthenticityAssessment({
      pdfHash: {
        uploadedSha256: "aaa",
        originalSha256: "aaa",
        exactMatch: true,
        status: "EXACT_MATCH",
        note: "match",
      },
      qr: buildNotPresentQrSummary([]),
      crypto: {
        checked: true,
        vcSignature: { status: "INVALID", detail: "bad sig" },
        issuerIdentity: { status: "INACTIVE", institutionName: "Old College" },
        certificateHash: { status: "MATCH", algorithm: "SHA-256" },
        blockchain: { status: "CONFIRMED" },
        note: "",
      },
      comparison: null,
      forensics: null,
      recordStatus: "issued",
      originalFound: true,
    });
    assert.equal(assessment.overallOutcome, "VERIFIED_TAMPERED");
    assert.equal(assessment.verdict, "LIKELY_FRAUD");
    assert.ok(assessment.authenticityScore <= 20);
  });
});

