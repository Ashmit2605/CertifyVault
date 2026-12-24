import { and, asc, desc, eq, lt, or } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { db } from "../db/index.js";
import {
  bulkImportDocuments,
  bulkImportJobs,
  certificateAuditLogs,
  certificates,
  users,
} from "../db/schema.js";
import {
  readCertificatePdf,
  readConsolidatedPdf,
  storeConsolidatedPdf,
} from "./certificate-storage.service.js";

const STALE_CONSOLIDATION_MS = 15 * 60_000;

export class PdfConsolidationError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "PdfConsolidationError";
  }
}

export interface ConsolidationSourceCertificate {
  certificateId: string;
  storageKey: string;
  certificateHash: string;
}

export interface BatchConsolidationSummary {
  jobId: number;
  batchStatus: typeof bulkImportJobs.$inferSelect.status;
  totalDocuments: number;
  completedDocuments: number;
  failedDocuments: number;
  consolidationStatus: typeof bulkImportJobs.$inferSelect.consolidationStatus;
  filename: string | null;
  fileSize: number | null;
  pageCount: number | null;
  error: string | null;
  createdAt: Date;
  consolidatedAt: Date | null;
  canDownload: boolean;
  canRetry: boolean;
}

export function getConsolidatedStorageKey(jobId: number): string {
  if (!Number.isSafeInteger(jobId) || jobId < 1) {
    throw new Error("Bulk import job ID is invalid.");
  }
  return `consolidated/batch-${jobId}.pdf`;
}

export function getConsolidatedFilename(jobId: number): string {
  if (!Number.isSafeInteger(jobId) || jobId < 1) {
    throw new Error("Bulk import job ID is invalid.");
  }
  return `certifyvault-batch-${jobId}.pdf`;
}

function sanitizeErrorMessage(error: unknown): string {
  const message =
    error instanceof Error ? error.message : "PDF consolidation failed.";
  return message
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted-url]")
    .slice(0, 1000);
}

export function toBatchConsolidationSummary(
  job: typeof bulkImportJobs.$inferSelect,
): BatchConsolidationSummary {
  const isBatchComplete =
    job.status === "completed" &&
    job.failedDocuments === 0 &&
    job.totalDocuments > 0;
  return {
    jobId: job.id,
    batchStatus: job.status,
    totalDocuments: job.totalDocuments,
    completedDocuments: job.completedDocuments,
    failedDocuments: job.failedDocuments,
    consolidationStatus: job.consolidationStatus,
    filename: job.consolidatedFilename,
    fileSize: job.consolidatedSize,
    pageCount: job.consolidatedPageCount,
    error: job.consolidationError,
    createdAt: job.createdAt,
    consolidatedAt: job.consolidatedAt,
    canDownload:
      job.consolidationStatus === "completed" &&
      Boolean(job.consolidatedStorageKey && job.consolidatedHash),
    canRetry: isBatchComplete && job.consolidationStatus === "failed",
  };
}

/**
 * Merges individual certificate PDFs sequentially in the provided order.
 * Reads one PDF at a time to keep memory usage bounded for large batches
 * while preserving original page dimensions, formatting, and quality.
 */
export async function mergeCertificatePdfs(
  items: ConsolidationSourceCertificate[],
  options: {
    readPdf?: (storageKey: string, expectedHash: string) => Promise<Buffer>;
    metadataDate?: Date;
    title?: string;
  } = {},
): Promise<{ pdf: Buffer; pageCount: number }> {
  if (items.length === 0) {
    throw new Error("No certificates were provided for consolidation.");
  }

  const readPdf = options.readPdf ?? readCertificatePdf;
  const mergedPdf = await PDFDocument.create();
  if (options.title) {
    mergedPdf.setTitle(options.title);
  }
  mergedPdf.setCreator("CertifyVault");
  mergedPdf.setProducer("CertifyVault PDF Consolidator");
  if (options.metadataDate && Number.isFinite(options.metadataDate.getTime())) {
    mergedPdf.setCreationDate(options.metadataDate);
    mergedPdf.setModificationDate(options.metadataDate);
  }

  let pageCount = 0;
  for (const item of items) {
    let sourceBytes: Buffer;
    try {
      sourceBytes = await readPdf(item.storageKey, item.certificateHash);
    } catch (error) {
      throw new Error(
        `Failed to retrieve PDF for certificate ${item.certificateId}: ${sanitizeErrorMessage(error)}`,
      );
    }

    if (
      sourceBytes.byteLength < 5 ||
      sourceBytes.subarray(0, 5).toString("ascii") !== "%PDF-"
    ) {
      throw new Error(
        `Certificate ${item.certificateId} does not contain a valid PDF header.`,
      );
    }

    let pageIndices: number[];
    let copiedPages: Awaited<ReturnType<typeof mergedPdf.copyPages>>;
    try {
      const sourcePdf = await PDFDocument.load(sourceBytes, {
        ignoreEncryption: false,
      });
      pageIndices = sourcePdf.getPageIndices();
      if (pageIndices.length === 0) {
        throw new Error(`Certificate ${item.certificateId} contains no PDF pages.`);
      }
      copiedPages = await mergedPdf.copyPages(sourcePdf, pageIndices);
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === `Certificate ${item.certificateId} contains no PDF pages.`
      ) {
        throw error;
      }
      throw new Error(
        `Certificate ${item.certificateId} is corrupted or unreadable: ${sanitizeErrorMessage(error)}`,
      );
    }

    for (const page of copiedPages) {
      mergedPdf.addPage(page);
    }
    pageCount += copiedPages.length;
  }

  const bytes = await mergedPdf.save({ useObjectStreams: true });
  return { pdf: Buffer.from(bytes), pageCount };
}

async function getAuthorizedIssuer(clerkUserId: string) {
  const [issuer] = await db
    .select({ id: users.id, role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.clerkId, clerkUserId))
    .limit(1);
  if (!issuer || issuer.role !== "issuer" || !issuer.isActive) {
    throw new PdfConsolidationError("An active issuer account is required.", 403);
  }
  return issuer;
}

async function claimJobForConsolidation(
  jobId: number,
  allowedStatuses: ("pending" | "failed")[],
) {
  const now = new Date();
  const statusCondition =
    allowedStatuses.length === 1
      ? eq(bulkImportJobs.consolidationStatus, allowedStatuses[0]!)
      : or(
          eq(bulkImportJobs.consolidationStatus, "pending"),
          eq(bulkImportJobs.consolidationStatus, "failed"),
        )!;

  const [claimed] = await db
    .update(bulkImportJobs)
    .set({
      consolidationStatus: "processing",
      consolidationStartedAt: now,
      consolidationError: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(bulkImportJobs.id, jobId),
        eq(bulkImportJobs.status, "completed"),
        eq(bulkImportJobs.failedDocuments, 0),
        statusCondition,
      ),
    )
    .returning();

  return claimed ?? null;
}

async function markConsolidationFailed(jobId: number, errorMessage: string) {
  const now = new Date();
  await db
    .update(bulkImportJobs)
    .set({
      consolidationStatus: "failed",
      consolidationError: sanitizeErrorMessage(errorMessage),
      consolidationStartedAt: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(bulkImportJobs.id, jobId),
        eq(bulkImportJobs.consolidationStatus, "processing"),
      ),
    );
}

async function executeClaimedConsolidation(
  job: typeof bulkImportJobs.$inferSelect,
): Promise<BatchConsolidationSummary> {
  const storageKey = getConsolidatedStorageKey(job.id);
  const filename = getConsolidatedFilename(job.id);

  try {
    if (job.totalDocuments <= 0 || job.failedDocuments > 0) {
      throw new Error(
        "Batch is incomplete or contains failed certificates and cannot be consolidated.",
      );
    }

    const rows = await db
      .select({
        rowNumber: bulkImportDocuments.rowNumber,
        documentStatus: bulkImportDocuments.status,
        certificateRowId: certificates.id,
        certificateId: certificates.certificateId,
        certificateStatus: certificates.status,
        storageKey: certificates.storageKey,
        certificateHash: certificates.certificateHash,
      })
      .from(bulkImportDocuments)
      .leftJoin(
        certificates,
        eq(bulkImportDocuments.certificateRowId, certificates.id),
      )
      .where(eq(bulkImportDocuments.jobId, job.id))
      .orderBy(asc(bulkImportDocuments.rowNumber));

    if (rows.length !== job.totalDocuments) {
      throw new Error(
        `Expected ${job.totalDocuments} batch records for consolidation, found ${rows.length}.`,
      );
    }

    const sources: ConsolidationSourceCertificate[] = [];
    for (const row of rows) {
      if (row.documentStatus !== "issued") {
        throw new Error(
          `Batch row ${row.rowNumber} is not completed (status: ${row.documentStatus}).`,
        );
      }
      if (
        row.certificateRowId === null ||
        !row.certificateId ||
        !row.storageKey ||
        !row.certificateHash
      ) {
        throw new Error(
          `Batch row ${row.rowNumber} is missing its stored certificate PDF reference.`,
        );
      }
      if (row.certificateStatus === "registration_failed") {
        throw new Error(
          `Certificate ${row.certificateId} failed registration and cannot be marked consolidated.`,
        );
      }
      sources.push({
        certificateId: row.certificateId,
        storageKey: row.storageKey,
        certificateHash: row.certificateHash,
      });
    }

    const { pdf, pageCount } = await mergeCertificatePdfs(sources, {
      metadataDate: job.createdAt,
      title: `CertifyVault Batch #${job.id}`,
    });

    const upload = await storeConsolidatedPdf(storageKey, pdf);
    const completedAt = new Date();

    const updated = await db.transaction(async (transaction) => {
      const [saved] = await transaction
        .update(bulkImportJobs)
        .set({
          consolidationStatus: "completed",
          consolidatedStorageKey: storageKey,
          consolidatedFilename: filename,
          consolidatedHash: upload.sha256,
          consolidatedSize: upload.size,
          consolidatedPageCount: pageCount,
          consolidationError: null,
          consolidationStartedAt: null,
          consolidatedAt: completedAt,
          updatedAt: completedAt,
        })
        .where(
          and(
            eq(bulkImportJobs.id, job.id),
            eq(bulkImportJobs.consolidationStatus, "processing"),
          ),
        )
        .returning();

      if (!saved) {
        throw new Error("Consolidation status could not be finalized.");
      }

      await transaction.insert(certificateAuditLogs).values({
        actorId: job.issuerId,
        certificateRowId: null,
        action: "bulk_import.consolidated",
        metadata: {
          jobId: job.id,
          filename,
          pageCount,
          size: upload.size,
          totalDocuments: job.totalDocuments,
          reusedExistingObject: upload.alreadyPresent ? 1 : 0,
        },
      });

      return saved;
    });

    return toBatchConsolidationSummary(updated);
  } catch (error) {
    const message = sanitizeErrorMessage(error);
    try {
      await markConsolidationFailed(job.id, message);
    } catch (updateError) {
      console.error("Failed to record PDF consolidation error:", {
        jobId: job.id,
        errorName: updateError instanceof Error ? updateError.name : "UnknownError",
      });
    }
    console.error("Bulk certificate PDF consolidation failed:", {
      jobId: job.id,
      errorMessage: message,
    });
    const [latest] = await db
      .select()
      .from(bulkImportJobs)
      .where(eq(bulkImportJobs.id, job.id))
      .limit(1);
    if (latest) return toBatchConsolidationSummary(latest);
    throw error;
  }
}

export async function consolidateBulkImportJob(
  jobId: number,
  options: { trigger?: "auto" | "retry" } = {},
): Promise<
  | { outcome: "completed" | "failed"; consolidation: BatchConsolidationSummary }
  | { outcome: "already_completed" | "already_processing" | "not_eligible"; consolidation: BatchConsolidationSummary }
  | { outcome: "not_found" }
> {
  const trigger = options.trigger ?? "auto";
  const claimed = await claimJobForConsolidation(
    jobId,
    trigger === "retry" ? ["pending", "failed"] : ["pending"],
  );

  if (!claimed) {
    const [existing] = await db
      .select()
      .from(bulkImportJobs)
      .where(eq(bulkImportJobs.id, jobId))
      .limit(1);
    if (!existing) return { outcome: "not_found" };
    const summary = toBatchConsolidationSummary(existing);
    if (existing.consolidationStatus === "completed") {
      return { outcome: "already_completed", consolidation: summary };
    }
    if (existing.consolidationStatus === "processing") {
      return { outcome: "already_processing", consolidation: summary };
    }
    return { outcome: "not_eligible", consolidation: summary };
  }

  const consolidation = await executeClaimedConsolidation(claimed);
  return {
    outcome: consolidation.consolidationStatus === "completed" ? "completed" : "failed",
    consolidation,
  };
}

export async function processPendingConsolidationsOnce(): Promise<boolean> {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - STALE_CONSOLIDATION_MS);

  // Recover consolidations stuck in "processing" after a worker restart/crash.
  await db
    .update(bulkImportJobs)
    .set({
      consolidationStatus: "pending",
      consolidationStartedAt: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(bulkImportJobs.status, "completed"),
        eq(bulkImportJobs.failedDocuments, 0),
        eq(bulkImportJobs.consolidationStatus, "processing"),
        lt(bulkImportJobs.consolidationStartedAt, staleBefore),
      ),
    );

  // Mark completed_with_errors / failed batches that are still "pending" as "failed"
  // so partial batches are never treated as pending or consolidated.
  await db
    .update(bulkImportJobs)
    .set({
      consolidationStatus: "failed",
      consolidationError:
        "Batch finished with errors; all certificates must succeed before consolidation.",
      updatedAt: now,
    })
    .where(
      and(
        or(
          eq(bulkImportJobs.status, "completed_with_errors"),
          eq(bulkImportJobs.status, "failed"),
        ),
        eq(bulkImportJobs.consolidationStatus, "pending"),
      ),
    );

  const [candidate] = await db
    .select({ id: bulkImportJobs.id })
    .from(bulkImportJobs)
    .where(
      and(
        eq(bulkImportJobs.status, "completed"),
        eq(bulkImportJobs.failedDocuments, 0),
        eq(bulkImportJobs.consolidationStatus, "pending"),
      ),
    )
    .orderBy(asc(bulkImportJobs.updatedAt))
    .limit(1);

  if (!candidate) return false;
  await consolidateBulkImportJob(candidate.id, { trigger: "auto" });
  return true;
}

export async function listIssuerBulkImportHistory(
  clerkUserId: string,
  limitValue?: unknown,
): Promise<BatchConsolidationSummary[]> {
  const issuer = await getAuthorizedIssuer(clerkUserId);
  const parsedLimit = Number(limitValue);
  const limit =
    Number.isInteger(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, 100)
      : 50;

  const jobs = await db
    .select()
    .from(bulkImportJobs)
    .where(eq(bulkImportJobs.issuerId, issuer.id))
    .orderBy(desc(bulkImportJobs.createdAt), desc(bulkImportJobs.id))
    .limit(limit);

  return jobs.map(toBatchConsolidationSummary);
}

export async function getBatchConsolidationStatus(
  clerkUserId: string,
  jobId: number,
): Promise<BatchConsolidationSummary> {
  const issuer = await getAuthorizedIssuer(clerkUserId);
  const [job] = await db
    .select()
    .from(bulkImportJobs)
    .where(
      and(
        eq(bulkImportJobs.id, jobId),
        eq(bulkImportJobs.issuerId, issuer.id),
      ),
    )
    .limit(1);

  if (!job) {
    throw new PdfConsolidationError("Bulk import batch not found.", 404);
  }
  return toBatchConsolidationSummary(job);
}

export async function downloadConsolidatedBatchPdf(
  clerkUserId: string,
  jobId: number,
): Promise<{
  filename: string;
  pdf: Buffer;
  fileSize: number;
  pageCount: number | null;
}> {
  const issuer = await getAuthorizedIssuer(clerkUserId);
  const [job] = await db
    .select()
    .from(bulkImportJobs)
    .where(
      and(
        eq(bulkImportJobs.id, jobId),
        eq(bulkImportJobs.issuerId, issuer.id),
      ),
    )
    .limit(1);

  if (!job) {
    throw new PdfConsolidationError("Bulk import batch not found.", 404);
  }
  if (
    job.consolidationStatus !== "completed" ||
    !job.consolidatedStorageKey ||
    !job.consolidatedHash
  ) {
    throw new PdfConsolidationError(
      "The consolidated PDF is not ready for download.",
      409,
    );
  }

  const pdf = await readConsolidatedPdf(
    job.consolidatedStorageKey,
    job.consolidatedHash,
  );
  const filename = job.consolidatedFilename ?? getConsolidatedFilename(job.id);

  await db.insert(certificateAuditLogs).values({
    actorId: issuer.id,
    certificateRowId: null,
    action: "bulk_import.consolidated_downloaded",
    metadata: {
      jobId: job.id,
      filename,
      size: pdf.byteLength,
    },
  });

  return {
    filename,
    pdf,
    fileSize: pdf.byteLength,
    pageCount: job.consolidatedPageCount,
  };
}

export async function retryBatchConsolidation(
  clerkUserId: string,
  jobId: number,
): Promise<{
  alreadyCompleted: boolean;
  consolidation: BatchConsolidationSummary;
}> {
  const issuer = await getAuthorizedIssuer(clerkUserId);
  const [job] = await db
    .select()
    .from(bulkImportJobs)
    .where(
      and(
        eq(bulkImportJobs.id, jobId),
        eq(bulkImportJobs.issuerId, issuer.id),
      ),
    )
    .limit(1);

  if (!job) {
    throw new PdfConsolidationError("Bulk import batch not found.", 404);
  }
  if (job.consolidationStatus === "completed") {
    return {
      alreadyCompleted: true,
      consolidation: toBatchConsolidationSummary(job),
    };
  }
  if (job.consolidationStatus === "processing") {
    throw new PdfConsolidationError(
      "Consolidation is already in progress for this batch.",
      409,
    );
  }
  if (
    job.status !== "completed" ||
    job.failedDocuments > 0 ||
    job.totalDocuments <= 0
  ) {
    throw new PdfConsolidationError(
      "Only fully completed batches without errors can be consolidated.",
      409,
    );
  }

  const claimed = await claimJobForConsolidation(job.id, ["pending", "failed"]);
  if (!claimed) {
    const [latest] = await db
      .select()
      .from(bulkImportJobs)
      .where(eq(bulkImportJobs.id, job.id))
      .limit(1);
    if (latest?.consolidationStatus === "completed") {
      return {
        alreadyCompleted: true,
        consolidation: toBatchConsolidationSummary(latest),
      };
    }
    throw new PdfConsolidationError(
      "Consolidation is already in progress for this batch.",
      409,
    );
  }

  // Execute consolidation in the background so large batches cannot time out the HTTP request.
  void executeClaimedConsolidation(claimed).catch((error: unknown) => {
    console.error("Background retry PDF consolidation failed:", {
      jobId: claimed.id,
      errorMessage: sanitizeErrorMessage(error),
    });
  });

  return {
    alreadyCompleted: false,
    consolidation: toBatchConsolidationSummary(claimed),
  };
}
