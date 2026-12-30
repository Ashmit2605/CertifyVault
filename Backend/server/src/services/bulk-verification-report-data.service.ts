import { inArray, or } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  bulkVerificationItems,
  bulkVerificationJobs,
  certificates,
} from "../db/schema.js";
import {
  BulkVerificationError,
  getBulkVerificationJobForClerk,
  type BulkFinalStatus,
} from "./bulk-verification.service.js";

// The single source for both report formats. Everything here is read-only: stored
// verification outcomes are copied, never recalculated.

type JobRow = typeof bulkVerificationJobs.$inferSelect;
type ItemRow = typeof bulkVerificationItems.$inferSelect;

export const REPORT_STATUSES: readonly BulkFinalStatus[] = [
  "VERIFIED",
  "INVALID",
  "INCONCLUSIVE",
  "MANUAL_REVIEW",
  "NOT_FOUND",
  "REVOKED",
  "EXPIRED",
];

export interface BulkReportRecord {
  serialNumber: number;
  sourcePage: number;
  holderName: string | null;
  certificateId: string | null;
  certificateNumber: string | null;
  certificateType: string | null;
  /** "registry" when OCR found no type and it came from the matched institutional record. */
  certificateTypeSource: "ocr" | "registry" | null;
  issuingInstitution: string | null;
  ocrCompleted: boolean;
  ocrConfidence: number | null;
  databaseStatus: string | null;
  blockchainStatus: string | null;
  finalStatus: BulkFinalStatus;
  manualReviewRequired: boolean;
  reason: string | null;
}

export interface BulkVerificationReport {
  jobId: number;
  sourceFilename: string;
  uploadedAt: Date;
  completedAt: Date;
  generatedAt: Date;
  total: number;
  counts: Record<BulkFinalStatus, number>;
  records: BulkReportRecord[];
}

export interface RegistryCertificateType {
  certificateId: string;
  certificateNumber: string | null;
  certificateType: string;
}

function text(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  return String(value).trim() || null;
}

function extractedText(item: ItemRow, key: string): string | null {
  const field = item.extracted?.[key];
  if (!field || typeof field !== "object") return null;
  return text((field as Record<string, unknown>).value);
}

function certificateIdOf(item: ItemRow) {
  return extractedText(item, "certificate_id")?.toUpperCase() ?? null;
}

function certificateNumberOf(item: ItemRow) {
  return text(item.certificateNumber)?.toUpperCase() ?? null;
}

function needsRegistryType(item: ItemRow) {
  return item.databaseResult === "MATCH" && !extractedText(item, "certificate_type");
}

function numericConfidence(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function assertReportable(job: JobRow, items: ItemRow[]): Date {
  if (job.status === "failed") {
    throw new BulkVerificationError(
      "This batch failed before every page was checked, so no report is available. Retry the batch first.",
      409,
    );
  }
  if ((job.status !== "completed" && job.status !== "completed_with_errors") || !job.completedAt) {
    throw new BulkVerificationError(
      "This batch is still being verified. The report will be available when every page has been checked.",
      409,
    );
  }
  const complete =
    items.length > 0 &&
    items.length === job.totalCount &&
    new Set(items.map((item) => item.pageNumber)).size === items.length &&
    items.every((item) =>
      item.finalStatus !== null && (item.status === "completed" || item.status === "failed"));
  if (!complete) {
    throw new BulkVerificationError(
      "The stored results for this batch are incomplete, so a report cannot be generated.",
      409,
    );
  }
  return job.completedAt;
}

export function buildBulkVerificationReport(
  job: JobRow,
  items: ItemRow[],
  registry: RegistryCertificateType[] = [],
  generatedAt = new Date(),
): BulkVerificationReport {
  const completedAt = assertReportable(job, items);
  const typeById = new Map(registry.map((row) => [row.certificateId.toUpperCase(), row]));
  const typeByNumber = new Map(registry.flatMap((row) =>
    row.certificateNumber ? [[row.certificateNumber.toUpperCase(), row] as const] : []));

  function registryType(item: ItemRow): string | null {
    if (!needsRegistryType(item)) return null;
    const byId = typeById.get(certificateIdOf(item) ?? "");
    const byNumber = typeByNumber.get(certificateNumberOf(item) ?? "");
    // Two different records means the match is unclear, so leave the type blank.
    if (byId && byNumber && byId.certificateId !== byNumber.certificateId) return null;
    return text((byId ?? byNumber)?.certificateType);
  }

  const counts = Object.fromEntries(
    REPORT_STATUSES.map((status) => [status, 0]),
  ) as Record<BulkFinalStatus, number>;

  const records = [...items]
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .map((item, index): BulkReportRecord => {
      const finalStatus = item.finalStatus as BulkFinalStatus;
      counts[finalStatus] += 1;
      const ocrType = extractedText(item, "certificate_type");
      const certificateType = ocrType ?? registryType(item);
      return {
        serialNumber: index + 1,
        sourcePage: item.pageNumber,
        holderName: text(item.holderName),
        certificateId: extractedText(item, "certificate_id"),
        certificateNumber: text(item.certificateNumber),
        certificateType,
        certificateTypeSource: ocrType ? "ocr" : certificateType ? "registry" : null,
        issuingInstitution: text(item.issuerName),
        ocrCompleted: item.ocrStatus === "completed",
        ocrConfidence: numericConfidence(item.ocrConfidence),
        databaseStatus: text(item.databaseResult),
        blockchainStatus: text(item.blockchainResult),
        finalStatus,
        manualReviewRequired: finalStatus === "MANUAL_REVIEW",
        reason: text(item.reason) ?? text(item.error),
      };
    });

  return {
    jobId: job.id,
    sourceFilename: job.originalFilename,
    uploadedAt: job.createdAt,
    completedAt,
    generatedAt,
    total: records.length,
    counts,
    records,
  };
}

async function findRegistryTypes(items: ItemRow[]): Promise<RegistryCertificateType[]> {
  const missing = items.filter(needsRegistryType);
  const ids = missing.flatMap((item) => certificateIdOf(item) ?? []);
  const numbers = missing.flatMap((item) => certificateNumberOf(item) ?? []);
  if (ids.length === 0 && numbers.length === 0) return [];
  return db.select({
    certificateId: certificates.certificateId,
    certificateNumber: certificates.certificateNumber,
    certificateType: certificates.certificateType,
  }).from(certificates).where(or(
    ids.length > 0 ? inArray(certificates.certificateId, ids) : undefined,
    numbers.length > 0 ? inArray(certificates.certificateNumber, numbers) : undefined,
  ));
}

/** Applies the same ownership and role checks as viewing the job. */
export async function loadBulkVerificationReport(clerkUserId: string, jobId: number) {
  if (!Number.isInteger(jobId) || jobId < 1 || jobId > 2_147_483_647) {
    throw new BulkVerificationError("Bulk verification job was not found.", 404);
  }
  const { job, items } = await getBulkVerificationJobForClerk(clerkUserId, jobId);
  assertReportable(job, items);
  return buildBulkVerificationReport(job, items, await findRegistryTypes(items));
}

export function bulkReportFilename(report: BulkVerificationReport, format: "pdf" | "csv") {
  const kind = format === "pdf" ? "Report" : "Data";
  const date = report.generatedAt.toISOString().slice(0, 10);
  return `CertifyVault_Bulk_Verification_${kind}_Job_${report.jobId}_${date}.${format}`;
}
