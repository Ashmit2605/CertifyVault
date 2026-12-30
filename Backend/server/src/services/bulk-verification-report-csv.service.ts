import type { BulkVerificationReport } from "./bulk-verification-report-data.service.js";

const HEADER = [
  "Job ID",
  "Source Filename",
  "Source Page",
  "Holder Name",
  "Certificate Type",
  "Issuing Institution",
  "OCR Confidence",
  "Database Status",
  "Blockchain Status",
  "Final Verification Status",
  "Manual Review Required",
  "Verification Reason",
  "Upload Timestamp",
  "Completion Timestamp",
];

function csvCell(value: string | number | boolean | null): string {
  if (value === null) return "";
  if (typeof value !== "string") return String(value);
  // Line breaks and control characters become spaces so each record stays on one line.
  let text = value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim();
  // Spreadsheets run cells that start with these characters (or their full-width forms) as formulas.
  if (/^[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(text)) text = `'${text}`;
  return /[",;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Missing values are empty cells. The byte order mark makes Excel read the file as UTF-8. */
export function generateBulkVerificationCsv(report: BulkVerificationReport): string {
  const rows = report.records.map((record) => [
    report.jobId,
    report.sourceFilename,
    record.sourcePage,
    record.holderName,
    record.certificateType,
    record.issuingInstitution,
    record.ocrConfidence,
    record.databaseStatus,
    record.blockchainStatus,
    record.finalStatus,
    record.manualReviewRequired,
    record.reason,
    report.uploadedAt.toISOString(),
    report.completedAt.toISOString(),
  ]);
  return `\uFEFF${[HEADER, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}
