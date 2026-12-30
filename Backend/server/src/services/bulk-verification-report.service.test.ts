import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { BulkVerificationError, type BulkFinalStatus } from "./bulk-verification.service.js";
import { generateBulkVerificationCsv } from "./bulk-verification-report-csv.service.js";
import {
  buildBulkVerificationReport,
  bulkReportFilename,
  REPORT_STATUSES,
} from "./bulk-verification-report-data.service.js";
import { generateBulkVerificationPdf } from "./bulk-verification-report-pdf.service.js";

type Job = Parameters<typeof buildBulkVerificationReport>[0];
type Item = Parameters<typeof buildBulkVerificationReport>[1][number];

const GENERATED = new Date("2026-12-29T10:00:00.000Z");
const LABELS: Record<BulkFinalStatus, string> = {
  VERIFIED: "Verified",
  INVALID: "Invalid",
  INCONCLUSIVE: "Inconclusive",
  MANUAL_REVIEW: "Manual review",
  NOT_FOUND: "Not found",
  REVOKED: "Revoked",
  EXPIRED: "Expired",
};

function makeItem(pageNumber: number, overrides: Partial<Item> = {}): Item {
  const now = new Date("2026-12-27T15:00:00.000Z");
  return {
    id: pageNumber, jobId: 7, pageNumber, status: "completed", finalStatus: "VERIFIED",
    holderName: `Holder ${pageNumber}`, certificateNumber: `INST-${pageNumber}`, issuerName: "Test Institute",
    extracted: { certificate_type: { value: "diploma" }, certificate_id: { value: `CV-${pageNumber}` } },
    ocrStatus: "completed", ocrConfidence: "0.987", databaseResult: "MATCH", blockchainResult: "CONFIRMED",
    reason: "All fields matched.", error: null, processingStartedAt: now, processedAt: now,
    processingDurationMs: 1, createdAt: now, updatedAt: now, ...overrides,
  };
}

function makeJob(totalCount: number, overrides: Partial<Job> = {}): Job {
  const now = new Date("2026-12-27T14:00:00.000Z");
  return {
    id: 7, verifierId: 1, idempotencyKey: "k", originalStorageKey: "s", originalFilename: "batch.pdf",
    originalHash: "h", originalSize: 1, totalCount, processedCount: totalCount, verifiedCount: 0,
    invalidCount: 0, inconclusiveCount: 0, manualReviewCount: 0, notFoundCount: 0, revokedCount: 0,
    expiredCount: 0, status: "completed_with_errors", failureMessage: null, processingStartedAt: now,
    completedAt: new Date("2026-12-27T15:01:08.164Z"), createdAt: now, updatedAt: now, ...overrides,
  };
}

function build(items: Item[], job: Partial<Job> = {}) {
  return buildBulkVerificationReport(makeJob(items.length, job), items, [], GENERATED);
}

function parseCsv(csv: string): Array<Record<string, string>> {
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const rows = csv.slice(1).trimEnd().split("\r\n").map((line) => {
    const cells: string[] = [];
    for (const match of line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)) {
      cells.push(match[1]?.replace(/""/g, '"') ?? match[2] ?? "");
    }
    return cells;
  });
  const header = rows.shift()!;
  return rows.map((row) => {
    assert.equal(row.length, header.length);
    return Object.fromEntries(header.map((name, index) => [name, row[index]!]));
  });
}

/** Text drawn with the built-in fonts, one entry per drawn line, grouped by content stream (page). */
function pdfText(pdf: Buffer): string[][] {
  const pages: string[][] = [];
  const raw = pdf.toString("latin1");
  for (const match of raw.matchAll(/stream\n/g)) {
    const start = match.index + match[0].length;
    let content: string;
    try {
      content = inflateSync(pdf.subarray(start, raw.indexOf("\nendstream", start))).toString("latin1");
    } catch {
      continue;
    }
    const lines = [...content.matchAll(/\[(.*?)\] TJ/g)].map((line) =>
      [...line[1]!.matchAll(/<([0-9a-f]+)>/g)].map((hex) => Buffer.from(hex[1]!, "hex").toString("latin1")).join(""));
    if (lines.length > 0) pages.push(lines);
  }
  return pages;
}

const count = (lines: string[], value: string) => lines.filter((line) => line === value).length;

async function assertConsistent(report: ReturnType<typeof build>) {
  const rows = parseCsv(generateBulkVerificationCsv(report));
  const pdf = await generateBulkVerificationPdf(report);
  const pages = pdfText(pdf);
  const pageCount = (await PDFDocument.load(pdf)).getPageCount();
  assert.equal(pages.length, pageCount);
  pages.forEach((lines, index) => assert.equal(count(lines, `Page ${index + 1} of ${pageCount}`), 1));

  assert.equal(rows.length, report.total);
  assert.equal(REPORT_STATUSES.reduce((sum, status) => sum + report.counts[status], 0), report.total);

  const findings = pages.findIndex((lines) => lines.includes("Verification findings"));
  const table = pages.slice(1, findings);
  for (const status of REPORT_STATUSES) {
    assert.equal(rows.filter((row) => row["Final Verification Status"] === status).length, report.counts[status]);
    // Only the pill sits right after a row, but these labels can repeat in the check columns.
    const shared = report.records.filter((record) =>
      (status === "NOT_FOUND" && record.databaseStatus === "NOT_FOUND") ||
      (status === "REVOKED" && record.blockchainStatus === "REVOKED")).length;
    assert.equal(count(table.flat(), LABELS[status]), report.counts[status] + shared, status);
  }
  // Every table page repeats the header.
  for (const lines of table) assert.ok(lines.includes("Holder name") && lines.includes("Final result"));
  return { rows, pages, table };
}

for (const status of ["VERIFIED", "INVALID"] as const) {
  test(`reports for a batch where every certificate is ${status}`, async () => {
    const report = build([1, 2, 3].map((page) => makeItem(page, { finalStatus: status })));
    assert.equal(report.counts[status], 3);
    await assertConsistent(report);
  });
}

test("mixed results reconcile between PDF, CSV and summary", async () => {
  const report = build(REPORT_STATUSES.map((finalStatus, index) => makeItem(index + 1, {
    finalStatus,
    databaseResult: finalStatus === "NOT_FOUND" ? "NOT_FOUND" : finalStatus === "MANUAL_REVIEW" ? "AMBIGUOUS" : "MATCH",
    blockchainResult: finalStatus === "NOT_FOUND" ? "NOT_CHECKED"
      : finalStatus === "INCONCLUSIVE" ? "UNAVAILABLE"
        : finalStatus === "REVOKED" ? "REVOKED" : "CONFIRMED",
    reason: `Reason for ${finalStatus}`,
  })));
  const { rows, pages } = await assertConsistent(report);
  assert.deepEqual(rows.map((row) => row["Manual Review Required"]),
    REPORT_STATUSES.map((status) => String(status === "MANUAL_REVIEW")));
  assert.equal(rows[2]!["Blockchain Status"], "UNAVAILABLE");
  const text = pages.flat();
  for (const status of REPORT_STATUSES) assert.equal(count(text, `Reason for ${status}`), 1);
  assert.equal(count(text, "Recommendation"), 1);
});

test("missing fields stay empty in the CSV and are explained in the PDF", async () => {
  const blank = { holderName: null, certificateNumber: null, issuerName: null, extracted: {}, ocrConfidence: null };
  const report = build([
    makeItem(1, { ...blank, finalStatus: "NOT_FOUND", databaseResult: "NOT_FOUND", blockchainResult: null, reason: null }),
    makeItem(2, { ...blank, status: "failed", ocrStatus: "failed", finalStatus: "INCONCLUSIVE", databaseResult: null, blockchainResult: null, reason: null, error: "OCR timed out" }),
  ]);
  const { rows, table } = await assertConsistent(report);
  for (const row of rows) {
    for (const name of ["Holder Name", "Certificate Type", "Issuing Institution", "OCR Confidence", "Blockchain Status"]) {
      assert.equal(row[name], "");
    }
  }
  assert.equal(rows[1]!["Verification Reason"], "OCR timed out");
  assert.equal(count(table.flat(), "Not extracted"), 3);
  assert.ok(count(table.flat(), "Not available") >= 4);
  assert.ok(!table.flat().includes("Unknown"));
});

test("certificate type falls back to the matched institutional record only", () => {
  const extracted = (id: string) => ({ certificate_id: { value: id }, certificate_type: { value: null } });
  const items = [
    makeItem(1, { extracted: extracted("CV-A"), certificateNumber: null }),
    makeItem(2, { extracted: extracted("CV-A"), certificateNumber: null, databaseResult: "NOT_FOUND" }),
    makeItem(3, { extracted: extracted("CV-A"), certificateNumber: "N-B" }),
    makeItem(4),
  ];
  const report = buildBulkVerificationReport(makeJob(4), items, [
    { certificateId: "CV-A", certificateNumber: "N-A", certificateType: "degree" },
    { certificateId: "CV-B", certificateNumber: "N-B", certificateType: "training" },
  ]);
  assert.deepEqual(report.records.map((record) => [record.certificateType, record.certificateTypeSource]),
    [["degree", "registry"], [null, null], [null, null], ["diploma", "ocr"]]);
});

test("a 100 certificate batch with long values includes every record once", async () => {
  const items = Array.from({ length: 100 }, (_, index) => makeItem(index + 1, {
    finalStatus: REPORT_STATUSES[index % 7]!,
    databaseResult: "MATCH",
    holderName: index % 5 === 0 ? `Venkatanarasimharajuvaripeta ${"Long Name ".repeat(18)}`.trim() : `Person ${index + 1}`,
    issuerName: index % 9 === 0 ? "W".repeat(255) : "Test Institute",
    reason: index % 11 === 0 ? "Very long explanation. ".repeat(300) : "Short reason",
  }));
  const report = build([...items].reverse());
  const { rows, table } = await assertConsistent(report);
  assert.deepEqual(rows.map((row) => Number(row["Source Page"])), items.map((item) => item.pageNumber));
  assert.ok(table.length > 3);
  for (let index = 1; index < 100; index += 1) {
    if (index % 5 !== 0) assert.equal(count(table.flat(), `Person ${index + 1}`), 1);
  }
});

test("CSV escapes special characters and neutralises formulas", () => {
  const report = build([
    makeItem(1, { holderName: 'O\'Neil, "Jo"', issuerName: "Universität\r\nशिक्षा", reason: "a;b" }),
    makeItem(2, { holderName: "=HYPERLINK(\"http://x\")", issuerName: "\t+1", reason: " @cmd" }),
  ], { originalFilename: "-2+3.pdf" });
  const csv = generateBulkVerificationCsv(report);
  assert.equal(csv.trimEnd().split("\n").length, 3);
  const rows = parseCsv(csv);
  assert.equal(rows[0]!["Holder Name"], 'O\'Neil, "Jo"');
  assert.equal(rows[0]!["Issuing Institution"], "Universität शिक्षा");
  assert.equal(rows[1]!["Holder Name"], "'=HYPERLINK(\"http://x\")");
  assert.equal(rows[1]!["Issuing Institution"], "'+1");
  assert.equal(rows[1]!["Verification Reason"], "'@cmd");
  assert.equal(rows[0]!["Source Filename"], "'-2+3.pdf");
  assert.equal(rows[0]!["OCR Confidence"], "0.987");
  assert.equal(rows[0]!["Upload Timestamp"], "2026-12-27T14:00:00.000Z");
  assert.equal(rows[0]!["Completion Timestamp"], "2026-12-27T15:01:08.164Z");
});

test("incomplete, failed and empty batches cannot be exported", () => {
  const conflict = (error: unknown) => error instanceof BulkVerificationError && error.statusCode === 409;
  const item = makeItem(1);
  assert.throws(() => build([item], { status: "processing", completedAt: null }), conflict);
  assert.throws(() => build([item], { status: "failed" }), conflict);
  assert.throws(() => build([]), conflict);
  assert.throws(() => build([item], { totalCount: 2 }), conflict);
  assert.throws(() => build([item, item]), conflict);
  assert.throws(() => build([makeItem(1, { finalStatus: null, status: "queued" })]), conflict);
});

test("report filenames include the job and generation date", () => {
  const report = build([makeItem(1)]);
  assert.equal(bulkReportFilename(report, "pdf"), "CertifyVault_Bulk_Verification_Report_Job_7_2026-12-29.pdf");
  assert.equal(bulkReportFilename(report, "csv"), "CertifyVault_Bulk_Verification_Data_Job_7_2026-12-29.csv");
});
