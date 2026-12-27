import { createHash } from "node:crypto";
import { and, asc, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import PDFDocumentKit from "pdfkit";
import { db, pool } from "../db/index.js";
import {
  bulkVerificationItems,
  bulkVerificationJobs,
  users,
} from "../db/schema.js";
import { verifyUploadedDocumentWorkflow } from "./document-verification.service.js";
import {
  readBulkVerificationPdf,
  storeBulkVerificationPdf,
} from "./certificate-storage.service.js";

export type BulkFinalStatus =
  | "VERIFIED"
  | "INVALID"
  | "INCONCLUSIVE"
  | "MANUAL_REVIEW"
  | "NOT_FOUND"
  | "REVOKED"
  | "EXPIRED";

export class BulkVerificationError extends Error {
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "BulkVerificationError";
  }
}

async function getVerifier(clerkUserId: string) {
  const [verifier] = await db
    .select({ id: users.id, role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.clerkId, clerkUserId))
    .limit(1);
  if (!verifier || !verifier.isActive) {
    throw new BulkVerificationError("An active CertifyVault profile is required.", 403);
  }
  if (verifier.role !== "verifier" && verifier.role !== "admin") {
    throw new BulkVerificationError("Verifier permissions are required.", 403);
  }
  return verifier;
}

function sanitizeText(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return String(value).trim().slice(0, 255);
}

function extractedValue(extracted: Record<string, unknown> | null | undefined, key: string) {
  const field = extracted?.[key];
  if (!field || typeof field !== "object") return "";
  return sanitizeText((field as Record<string, unknown>).value);
}

function sanitizeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Bulk verification failed.";
  return message.replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted-url]").slice(0, 1000);
}

function csvSafe(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+@\-]/.test(text)) text = `'${text}`;
  return `"${text.split('"').join('""')}"`;
}

export function getBulkVerificationKey(hash: string): string {
  return `bulk-verification/batch-${hash}.pdf`;
}

export async function createBulkVerificationJob(input: {
  clerkUserId: string;
  pdf: Buffer;
  filename: string;
  idempotencyKey?: string;
}) {
  if (!input.pdf || input.pdf.byteLength === 0) {
    throw new BulkVerificationError("Upload a non-empty PDF.");
  }
  if (input.pdf.byteLength > 25 * 1024 * 1024) {
    throw new BulkVerificationError("The consolidated PDF must be 25 MB or smaller.", 413);
  }
  if (input.pdf.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new BulkVerificationError("Unsupported file format. Upload a PDF.", 415);
  }

  let source: PDFDocument;
  try {
    source = await PDFDocument.load(input.pdf, { ignoreEncryption: false });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/encrypt/i.test(message)) {
      throw new BulkVerificationError("Encrypted PDFs cannot be processed.", 415);
    }
    throw new BulkVerificationError("The PDF is corrupted or unreadable.", 415);
  }
  const pageCount = source.getPageCount();
  if (pageCount < 1) throw new BulkVerificationError("The PDF contains no pages.");
  if (pageCount > 100) {
    throw new BulkVerificationError("A consolidated PDF can contain at most 100 certificate pages.", 413);
  }

  const verifier = await getVerifier(input.clerkUserId);
  const hash = createHash("sha256").update(input.pdf).digest("hex");
  const idempotencyKey =
    input.idempotencyKey?.trim().slice(0, 128) || `pdf-${hash}`;

  const [existing] = await db
    .select()
    .from(bulkVerificationJobs)
    .where(and(
      eq(bulkVerificationJobs.verifierId, verifier.id),
      eq(bulkVerificationJobs.idempotencyKey, idempotencyKey),
    ))
    .limit(1);
  if (existing) return getBulkVerificationJob(verifier, existing.id);

  const storageKey = getBulkVerificationKey(hash);
  const stored = await storeBulkVerificationPdf(storageKey, input.pdf);
  let job;
  try {
    [job] = await db.insert(bulkVerificationJobs).values({
      verifierId: verifier.id,
      idempotencyKey,
      originalStorageKey: storageKey,
      originalFilename: input.filename.slice(0, 255),
      originalHash: stored.sha256,
      originalSize: stored.size,
      totalCount: pageCount,
      status: "queued",
    }).returning();
  } catch (error) {
    // The unique idempotency constraint handles concurrent duplicate submissions.
    const [concurrent] = await db
      .select()
      .from(bulkVerificationJobs)
      .where(and(
        eq(bulkVerificationJobs.verifierId, verifier.id),
        eq(bulkVerificationJobs.idempotencyKey, idempotencyKey),
      ))
      .limit(1);
    if (concurrent) return getBulkVerificationJob(verifier, concurrent.id);
    throw error;
  }
  if (!job) throw new BulkVerificationError("The bulk verification job could not be created.", 500);

  await db.insert(bulkVerificationItems).values(
    Array.from({ length: pageCount }, (_, index) => ({
      jobId: job.id,
      pageNumber: index + 1,
      status: "queued" as const,
    })),
  );
  return getBulkVerificationJob(verifier, job.id);
}

async function authorizeJob(clerkUserId: string, jobId: number) {
  const actor = await getVerifier(clerkUserId);
  const [job] = await db.select().from(bulkVerificationJobs)
    .where(eq(bulkVerificationJobs.id, jobId))
    .limit(1);
  if (!job) throw new BulkVerificationError("Bulk verification job was not found.", 404);
  if (actor.role !== "admin" && job.verifierId !== actor.id) {
    throw new BulkVerificationError("You do not have access to this bulk verification job.", 403);
  }
  return { actor, job };
}

export async function getBulkVerificationJob(
  actor: { id: number; role: string },
  jobId: number,
) {
  const [job] = await db.select().from(bulkVerificationJobs)
    .where(eq(bulkVerificationJobs.id, jobId))
    .limit(1);
  if (!job) throw new BulkVerificationError("Bulk verification job was not found.", 404);
  if (actor.role !== "admin" && job.verifierId !== actor.id) {
    throw new BulkVerificationError("You do not have access to this bulk verification job.", 403);
  }
  const items = await db.select().from(bulkVerificationItems)
    .where(eq(bulkVerificationItems.jobId, jobId))
    .orderBy(asc(bulkVerificationItems.pageNumber));
  return { job, items };
}

export async function getBulkVerificationJobForClerk(clerkUserId: string, jobId: number) {
  const [actor] = await db.select({ id: users.id, role: users.role, isActive: users.isActive })
    .from(users).where(eq(users.clerkId, clerkUserId)).limit(1);
  if (!actor || !actor.isActive) throw new BulkVerificationError("Authentication required.", 403);
  return getBulkVerificationJob(actor, jobId);
}

export async function listBulkVerificationJobs(clerkUserId: string, limit = 20, offset = 0) {
  const verifier = await getVerifier(clerkUserId);
  const where = verifier.role === "admin"
    ? undefined
    : eq(bulkVerificationJobs.verifierId, verifier.id);
  const jobs = await db.select().from(bulkVerificationJobs)
    .where(where)
    .orderBy(desc(bulkVerificationJobs.createdAt))
    .limit(Math.min(Math.max(limit, 1), 100))
    .offset(Math.max(offset, 0));
  return jobs;
}

export async function listBulkVerificationItems(
  clerkUserId: string,
  jobId: number,
  limit = 100,
  offset = 0,
) {
  await authorizeJob(clerkUserId, jobId);
  return db.select().from(bulkVerificationItems)
    .where(eq(bulkVerificationItems.jobId, jobId))
    .orderBy(asc(bulkVerificationItems.pageNumber))
    .limit(Math.min(Math.max(limit, 1), 100))
    .offset(Math.max(offset, 0));
}

export function mapStrictStatus(report: Awaited<ReturnType<typeof verifyUploadedDocumentWorkflow>>) {
  const lifecycleStatus = report.originalRecord?.lifecycleStatus ?? null;
  const crypto = report.cryptographicVerification;
  const blockchainStatus = crypto?.blockchain.status ?? "NOT_CHECKED";
  const hashStatus = crypto?.certificateHash.status ?? "NOT_AVAILABLE";
  const confidence = report.uploadedDocument?.averageConfidence ?? null;

  if (lifecycleStatus === "revoked" || blockchainStatus === "REVOKED") {
    return { finalStatus: "REVOKED" as const, databaseResult: "MATCH", blockchainResult: blockchainStatus };
  }
  if (lifecycleStatus === "expired") {
    return { finalStatus: "EXPIRED" as const, databaseResult: "MATCH", blockchainResult: blockchainStatus };
  }
  if (report.status === "ORIGINAL_NOT_FOUND") {
    return { finalStatus: "NOT_FOUND" as const, databaseResult: "NOT_FOUND", blockchainResult: "NOT_CHECKED" };
  }
  if (hashStatus === "MISMATCH" || blockchainStatus === "MISMATCH" || report.status === "MISMATCH") {
    return { finalStatus: "INVALID" as const, databaseResult: "MATCH", blockchainResult: blockchainStatus };
  }
  if (report.status === "PROCESSING_FAILED" || report.status === "ORIGINAL_FILE_UNAVAILABLE") {
    return { finalStatus: "INCONCLUSIVE" as const, databaseResult: report.originalRecord ? "MATCH" : "NOT_CHECKED", blockchainResult: blockchainStatus };
  }
  if (blockchainStatus === "UNAVAILABLE" || blockchainStatus === "UNCONFIRMED" || blockchainStatus === "NOT_CHECKED") {
    return { finalStatus: "INCONCLUSIVE" as const, databaseResult: "MATCH", blockchainResult: blockchainStatus };
  }
  if (
    confidence !== null && confidence < 0.6 ||
    report.status === "MANUAL_REVIEW"
  ) {
    return { finalStatus: "MANUAL_REVIEW" as const, databaseResult: "AMBIGUOUS", blockchainResult: blockchainStatus };
  }
  if (
    report.status === "VERIFIED_MATCH" &&
    lifecycleStatus === "issued" &&
    blockchainStatus === "CONFIRMED" &&
    hashStatus === "MATCH"
  ) {
    return { finalStatus: "VERIFIED" as const, databaseResult: "MATCH", blockchainResult: blockchainStatus };
  }
  return { finalStatus: "INCONCLUSIVE" as const, databaseResult: report.originalRecord ? "MATCH" : "NOT_FOUND", blockchainResult: blockchainStatus };
}

async function recomputeJob(jobId: number) {
  const items = await db.select({
    finalStatus: bulkVerificationItems.finalStatus,
    status: bulkVerificationItems.status,
  }).from(bulkVerificationItems).where(eq(bulkVerificationItems.jobId, jobId));
  const counts = {
    processedCount: items.filter((item) => item.status === "completed" || item.status === "failed").length,
    verifiedCount: items.filter((item) => item.finalStatus === "VERIFIED").length,
    invalidCount: items.filter((item) => item.finalStatus === "INVALID").length,
    inconclusiveCount: items.filter((item) => item.finalStatus === "INCONCLUSIVE").length,
    manualReviewCount: items.filter((item) => item.finalStatus === "MANUAL_REVIEW").length,
    notFoundCount: items.filter((item) => item.finalStatus === "NOT_FOUND").length,
    revokedCount: items.filter((item) => item.finalStatus === "REVOKED").length,
    expiredCount: items.filter((item) => item.finalStatus === "EXPIRED").length,
  };
  const [job] = await db.select().from(bulkVerificationJobs)
    .where(eq(bulkVerificationJobs.id, jobId)).limit(1);
  if (!job) return;
  const remaining = job.totalCount - counts.processedCount;
  const status = remaining > 0
    ? "processing"
    : counts.invalidCount + counts.inconclusiveCount + counts.manualReviewCount + counts.notFoundCount + counts.revokedCount + counts.expiredCount > 0
      ? "completed_with_errors"
      : "completed";
  await db.update(bulkVerificationJobs).set({
    ...counts,
    status,
    completedAt: remaining === 0 ? new Date() : null,
    updatedAt: new Date(),
  }).where(eq(bulkVerificationJobs.id, jobId));
}

// Longer than the slowest page should take, so a page still marked "processing"
// after this was abandoned (for example, by a server restart).
const STALE_PAGE_MS = 10 * 60 * 1000;

function claimablePage() {
  return or(
    eq(bulkVerificationItems.status, "queued"),
    and(
      eq(bulkVerificationItems.status, "processing"),
      lt(bulkVerificationItems.processingStartedAt, new Date(Date.now() - STALE_PAGE_MS)),
    ),
  );
}

export async function processBulkVerificationJob(jobId: number) {
  const [job] = await db.select().from(bulkVerificationJobs)
    .where(eq(bulkVerificationJobs.id, jobId)).limit(1);
  if (!job) return;

  const items = await db.select().from(bulkVerificationItems)
    .where(and(eq(bulkVerificationItems.jobId, jobId), claimablePage()))
    .orderBy(asc(bulkVerificationItems.pageNumber));
  if (items.length === 0) {
    await recomputeJob(jobId);
    return;
  }

  await db.update(bulkVerificationJobs).set({
    status: "processing",
    processingStartedAt: job.processingStartedAt ?? new Date(),
    failureMessage: null,
    updatedAt: new Date(),
  }).where(eq(bulkVerificationJobs.id, jobId));

  let source: PDFDocument;
  try {
    const pdf = await readBulkVerificationPdf(job.originalStorageKey, job.originalHash);
    source = await PDFDocument.load(pdf, { ignoreEncryption: false });
  } catch (error) {
    await db.update(bulkVerificationJobs).set({
      status: "failed",
      failureMessage: sanitizeErrorMessage(error),
      updatedAt: new Date(),
    }).where(eq(bulkVerificationJobs.id, jobId));
    return;
  }

  for (const item of items) {
    const started = Date.now();
    // Claim the page atomically so another worker cannot process it as well.
    const [claimed] = await db.update(bulkVerificationItems).set({
      status: "processing",
      finalStatus: null,
      processingStartedAt: new Date(),
      error: null,
      updatedAt: new Date(),
    }).where(and(eq(bulkVerificationItems.id, item.id), claimablePage()))
      .returning({ id: bulkVerificationItems.id });
    if (!claimed) continue;

    try {
      const single = await PDFDocument.create();
      const [page] = await single.copyPages(source, [item.pageNumber - 1]);
      single.addPage(page);
      const bytes = await single.save({ useObjectStreams: true });
      const report = await verifyUploadedDocumentWorkflow({
        fileBuffer: Buffer.from(bytes),
        filename: `certificate-page-${item.pageNumber}.pdf`,
        declaredMimeType: "application/pdf",
        includeDiffMap: false,
      });
      const mapped = mapStrictStatus(report);
      const extraction = report.uploadedDocument?.extraction ?? null;
      const issuerName =
        report.originalRecord?.institutionName ||
        extractedValue(extraction as Record<string, unknown> | null, "institution_name") ||
        null;
      await db.update(bulkVerificationItems).set({
        status: "completed",
        finalStatus: mapped.finalStatus,
        holderName: extractedValue(extraction as Record<string, unknown> | null, "student_name") || null,
        certificateNumber: extractedValue(extraction as Record<string, unknown> | null, "certificate_number") || null,
        issuerName,
        extracted: extraction ? (extraction as unknown as Record<string, unknown>) : {},
        ocrStatus: report.status === "PROCESSING_FAILED" ? "failed" : "completed",
        ocrConfidence: report.uploadedDocument?.averageConfidence?.toString() ?? null,
        databaseResult: mapped.databaseResult,
        blockchainResult: mapped.blockchainResult,
        reason: report.reasons.join(" ") || null,
        error: null,
        processedAt: new Date(),
        processingDurationMs: Date.now() - started,
        updatedAt: new Date(),
      }).where(eq(bulkVerificationItems.id, item.id));
    } catch (error) {
      await db.update(bulkVerificationItems).set({
        status: "failed",
        finalStatus: "INCONCLUSIVE",
        ocrStatus: "failed",
        reason: "The certificate page could not be processed.",
        error: sanitizeErrorMessage(error),
        processedAt: new Date(),
        processingDurationMs: Date.now() - started,
        updatedAt: new Date(),
      }).where(eq(bulkVerificationItems.id, item.id));
    }
  }
  await recomputeJob(jobId);
}

export async function processPendingBulkVerificationJobsOnce() {
  const jobs = await db.select({ id: bulkVerificationJobs.id })
    .from(bulkVerificationJobs)
    .where(inArray(bulkVerificationJobs.status, ["queued", "processing"]))
    .orderBy(asc(bulkVerificationJobs.createdAt))
    .limit(10);
  for (const { id } of jobs) {
    try {
      await processBulkVerificationJob(id);
    } catch (error) {
      // One broken batch must not block the others.
      console.error(`Bulk verification job ${id} failed:`, sanitizeErrorMessage(error));
    }
  }
}

let workerStarted = false;
export function startBulkVerificationWorker() {
  if (workerStarted) return;
  workerStarted = true;
  let running = false;
  const run = async () => {
    // A batch usually takes longer than the interval, so never overlap runs.
    if (running) return;
    running = true;
    try {
      await processPendingBulkVerificationJobsOnce();
    } catch (error) {
      console.error("Bulk verification worker failed:", sanitizeErrorMessage(error));
    } finally {
      running = false;
    }
  };
  void run();
  setInterval(() => void run(), 10_000);
}

export async function retryBulkVerificationJob(clerkUserId: string, jobId: number) {
  await authorizeJob(clerkUserId, jobId);
  await db.update(bulkVerificationItems).set({
    status: "queued",
    finalStatus: null,
    ocrStatus: "pending",
    reason: null,
    error: null,
    updatedAt: new Date(),
  }).where(and(
    eq(bulkVerificationItems.jobId, jobId),
    // A page the OCR service could not process is "completed" but was never really checked.
    or(
      eq(bulkVerificationItems.status, "failed"),
      and(eq(bulkVerificationItems.status, "completed"), eq(bulkVerificationItems.ocrStatus, "failed")),
    ),
  ));
  await db.update(bulkVerificationJobs).set({
    status: "queued",
    failureMessage: null,
    completedAt: null,
    updatedAt: new Date(),
  }).where(eq(bulkVerificationJobs.id, jobId));
  return getBulkVerificationJobForClerk(clerkUserId, jobId);
}

export async function getBulkVerificationCsv(clerkUserId: string, jobId: number) {
  const data = await getBulkVerificationJobForClerk(clerkUserId, jobId);
  const header = [
    "Job ID", "Page number", "Certificate holder", "Certificate number", "Issuer",
    "OCR confidence", "OCR status", "Database matching result", "Blockchain result",
    "Final verification status", "Reason", "Processing timestamp",
  ];
  const rows = data.items.map((item) => [
    jobId, item.pageNumber, item.holderName ?? "", item.certificateNumber ?? "",
    item.issuerName ?? "", item.ocrConfidence ?? "", item.ocrStatus,
    item.databaseResult ?? "", item.blockchainResult ?? "", item.finalStatus ?? "PENDING",
    item.reason ?? item.error ?? "", item.processedAt?.toISOString() ?? "",
  ]);
  return [header, ...rows].map((row) => row.map(csvSafe).join(",")).join("\r\n");
}

export async function getBulkVerificationPdfReport(clerkUserId: string, jobId: number) {
  const data = await getBulkVerificationJobForClerk(clerkUserId, jobId);
  const doc = new PDFDocumentKit({ margin: 50 });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.fontSize(18).fillColor("#0B1F4D").text("CertifyVault Bulk Certificate Verification Report");
  doc.moveDown(0.5).fontSize(10).fillColor("#334155");
  doc.text(`Job ID: ${data.job.id}`);
  doc.text(`Original filename: ${data.job.originalFilename}`);
  doc.text(`Uploaded: ${data.job.createdAt.toISOString()}`);
  doc.text(`Completed: ${data.job.completedAt?.toISOString() ?? "Pending"}`);
  doc.text(`Pages: ${data.job.totalCount} · Status: ${data.job.status}`);
  doc.moveDown();
  doc.text(`Verified: ${data.job.verifiedCount}  Invalid: ${data.job.invalidCount}  Inconclusive: ${data.job.inconclusiveCount}`);
  doc.text(`Manual review: ${data.job.manualReviewCount}  Not found: ${data.job.notFoundCount}  Revoked: ${data.job.revokedCount}  Expired: ${data.job.expiredCount}`);
  doc.moveDown();
  for (const item of data.items) {
    doc.moveDown(0.25).fontSize(11).fillColor("#0B1F4D").text(`Page ${item.pageNumber} — ${item.finalStatus ?? "PENDING"}`);
    doc.fontSize(9).fillColor("#334155");
    doc.text(`Holder: ${item.holderName ?? "Unknown"}  Certificate: ${item.certificateNumber ?? "Unknown"}`);
    doc.text(`Issuer: ${item.issuerName ?? "Unknown"}  OCR confidence: ${item.ocrConfidence ?? "N/A"}`);
    doc.text(`Database: ${item.databaseResult ?? "Not checked"}  Blockchain: ${item.blockchainResult ?? "Not checked"}`);
    doc.text(`Reason: ${item.reason ?? item.error ?? "No result available."}`, { width: 495 });
  }
  doc.end();
  return finished;
}
