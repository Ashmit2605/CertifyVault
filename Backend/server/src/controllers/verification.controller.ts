import type { Request, Response, NextFunction } from "express";
import { BlockchainServiceError } from "../services/blockchain.service.js";
import { CertificateServiceError } from "../services/certificate.service.js";
import {
  detectVerificationDocumentType,
  verifyUploadedDocumentWorkflow,
} from "../services/document-verification.service.js";
import {
  checkOcrServiceHealth,
  OcrServiceError,
} from "../services/ocr.service.js";
import { verifyCertificate as verifyCertificateService } from "../services/verification.service.js";
import {
  getOriginalCertificatePdfForVerifier,
  verifyByReference,
} from "../services/verifier-reference.service.js";
import {
  createBulkVerificationJob,
  getBulkVerificationJobForClerk,
  listBulkVerificationItems,
  listBulkVerificationJobs,
  retryBulkVerificationJob,
  BulkVerificationError,
} from "../services/bulk-verification.service.js";
import { generateBulkVerificationCsv } from "../services/bulk-verification-report-csv.service.js";
import {
  bulkReportFilename,
  loadBulkVerificationReport,
} from "../services/bulk-verification-report-data.service.js";
import { generateBulkVerificationPdf } from "../services/bulk-verification-report-pdf.service.js";

async function verify(
  certificateId: string,
  token: unknown,
  res: Response,
  next: NextFunction,
  requestedVerificationUrl?: string,
) {
  if (!certificateId || typeof token !== "string" || !token) {
    res.status(400).json({
      success: false,
      message: "A certificate ID and signed QR token are required.",
    });
    return;
  }

  try {
    const result = await verifyCertificateService(
      certificateId,
      token,
      requestedVerificationUrl,
    );
    res.json({
      success: result.valid,
      data: result,
    });
  } catch (error) {
    if (error instanceof BlockchainServiceError) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
      return;
    }
    if (error instanceof CertificateServiceError) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
      return;
    }
    next(error);
  }
}

export async function verifyCertificate(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const certificateId = String(req.body?.certificateId ?? "");
  const token = req.body?.token;
  await verify(certificateId, token, res, next);
}

export async function verifyCertificateQr(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const certificateId = String(req.params.certificateId ?? "");
  const requestedUrl = new URL(
    req.originalUrl,
    `${req.protocol}://${req.get("host")}`,
  );
  requestedUrl.searchParams.delete("token");
  await verify(
    certificateId,
    req.query.token,
    res,
    next,
    requestedUrl.toString(),
  );
}

function parseOptionalPositiveInt(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseOptionalTrimmedString(
  value: unknown,
  maxLength = 120,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) return null;
  return trimmed;
}

export async function getOcrHealth(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const health = await checkOcrServiceHealth();
    res.json({
      success: health.status === "ok",
      data: health,
    });
  } catch (error) {
    if (error instanceof OcrServiceError) {
      res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
      return;
    }
    next(error);
  }
}

export async function verifyUploadedDocument(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const file = req.file;
  if (!file || !file.buffer || file.buffer.length === 0) {
    res.status(400).json({
      success: false,
      message: "Upload a PDF, PNG, JPG, or JPEG certificate document in the 'file' field.",
    });
    return;
  }

  const detected = detectVerificationDocumentType(file.buffer);
  if (!detected) {
    res.status(415).json({
      success: false,
      message:
        "Unsupported or corrupted file format. Only PDF, PNG, JPG, and JPEG documents are allowed.",
    });
    return;
  }

  const includeDiffMap =
    String(req.body?.includeDiffMap ?? "").toLowerCase() === "true";
  const langHint = parseOptionalTrimmedString(req.body?.lang, 16) ?? undefined;

  try {
    const report = await verifyUploadedDocumentWorkflow({
      fileBuffer: file.buffer,
      filename: file.originalname || `certificate.${detected.extension}`,
      declaredMimeType: file.mimetype,
      includeDiffMap,
      ...(langHint ? { langHint } : {}),
      hints: {
        institutionId: parseOptionalPositiveInt(req.body?.institutionId),
        certificateId: parseOptionalTrimmedString(req.body?.certificateId, 100),
        certificateNumber: parseOptionalTrimmedString(
          req.body?.certificateNumber,
          100,
        ),
        prn: parseOptionalTrimmedString(req.body?.prn, 100),
      },
    });

    const httpStatus =
      report.status === "PROCESSING_FAILED" ? 502 : 200;

    res.status(httpStatus).json({
      success: report.status === "VERIFIED_MATCH",
      data: report,
    });
  } catch (error) {
    if (error instanceof OcrServiceError) {
      res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
      return;
    }
    next(error);
  }
}

export async function verifyCertificateReference(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const reference = String(req.body?.reference ?? "");
  const token = typeof req.body?.token === "string" ? req.body.token : null;
  if (!reference.trim()) {
    res.status(400).json({
      success: false,
      message: "Enter a certificate ID or verification link.",
    });
    return;
  }

  try {
    const report = await verifyByReference(reference, token);
    res.set("Cache-Control", "no-store").json({
      success: report.valid,
      data: report,
    });
  } catch (error) {
    if (
      error instanceof BlockchainServiceError ||
      error instanceof CertificateServiceError
    ) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
      return;
    }
    next(error);
  }
}

export async function viewOriginalCertificatePdf(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const certificateId = String(req.params.certificateId ?? "");
  try {
    const { certificateId: id, pdf } =
      await getOriginalCertificatePdfForVerifier(certificateId);
    res
      .status(200)
      .set("Cache-Control", "no-store")
      .set("Referrer-Policy", "no-referrer")
      .set("Content-Disposition", `inline; filename="${id}.pdf"`)
      .type("application/pdf")
      .send(pdf);
  } catch (error) {
    if (error instanceof CertificateServiceError) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
      return;
    }
    next(error);
  }
}

function bulkClerkUserId(res: Response): string | null {
  return typeof res.locals.clerkUserId === "string" ? res.locals.clerkUserId : null;
}

export async function createBulkVerification(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = bulkClerkUserId(res);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  const file = req.file;
  if (!file?.buffer) {
    res.status(400).json({ success: false, message: "Upload exactly one consolidated PDF." });
    return;
  }
  try {
    const idempotencyKey = req.header("X-Idempotency-Key");
    const result = await createBulkVerificationJob({
      clerkUserId,
      pdf: file.buffer,
      filename: file.originalname || "consolidated-certificates.pdf",
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
    res.status(202).json({ success: true, data: result });
  } catch (error) {
    if (error instanceof BulkVerificationError) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
}

export async function listBulkVerifications(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = bulkClerkUserId(res);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  try {
    const limit = Number(req.query.limit ?? 20);
    const offset = Number(req.query.offset ?? 0);
    const jobs = await listBulkVerificationJobs(clerkUserId, limit, offset);
    res.json({ success: true, data: { jobs } });
  } catch (error) {
    if (error instanceof BulkVerificationError) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
}

export async function getBulkVerification(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = bulkClerkUserId(res);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  const jobId = Number(req.params.jobId);
  try {
    const data = await getBulkVerificationJobForClerk(clerkUserId, jobId);
    res.set("Cache-Control", "no-store").json({ success: true, data });
  } catch (error) {
    if (error instanceof BulkVerificationError) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
}

export async function getBulkVerificationItems(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = bulkClerkUserId(res);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  try {
    const items = await listBulkVerificationItems(
      clerkUserId,
      Number(req.params.jobId),
      Number(req.query.limit ?? 100),
      Number(req.query.offset ?? 0),
    );
    res.set("Cache-Control", "no-store").json({ success: true, data: { items } });
  } catch (error) {
    if (error instanceof BulkVerificationError) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
}

export async function retryBulkVerification(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = bulkClerkUserId(res);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  try {
    const data = await retryBulkVerificationJob(clerkUserId, Number(req.params.jobId));
    res.status(202).json({ success: true, data });
  } catch (error) {
    if (error instanceof BulkVerificationError) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
}

async function sendBulkVerificationReport(
  format: "csv" | "pdf",
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = bulkClerkUserId(res);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  try {
    const report = await loadBulkVerificationReport(clerkUserId, Number(req.params.jobId));
    let body: string | Buffer;
    try {
      body = format === "pdf"
        ? await generateBulkVerificationPdf(report)
        : generateBulkVerificationCsv(report);
    } catch (error) {
      console.error(`Bulk verification ${format} report for job ${report.jobId} failed:`, error);
      throw new BulkVerificationError(
        `The ${format.toUpperCase()} report could not be generated. Please try again.`,
        500,
      );
    }
    res.set("Cache-Control", "no-store")
      .set("Content-Disposition", `attachment; filename="${bulkReportFilename(report, format)}"`)
      .type(format === "pdf" ? "application/pdf" : "text/csv")
      .send(body);
  } catch (error) {
    if (error instanceof BulkVerificationError) {
      res.status(error.statusCode).json({ success: false, message: error.message });
      return;
    }
    next(error);
  }
}

export async function downloadBulkVerificationCsv(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  await sendBulkVerificationReport("csv", req, res, next);
}

export async function downloadBulkVerificationPdf(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  await sendBulkVerificationReport("pdf", req, res, next);
}
