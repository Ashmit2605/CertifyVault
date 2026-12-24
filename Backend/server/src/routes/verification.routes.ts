import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import {
  createBulkVerification,
  downloadBulkVerificationCsv,
  downloadBulkVerificationPdf,
  getOcrHealth,
  getBulkVerification,
  getBulkVerificationItems,
  listBulkVerifications,
  retryBulkVerification,
  verifyCertificate,
  verifyCertificateQr,
  verifyCertificateReference,
  verifyUploadedDocument,
  viewOriginalCertificatePdf,
} from "../controllers/verification.controller.js";
import {
  getSingleVerificationReport,
  getVerifierDashboard,
  getVerifierReports,
  patchSaveVerificationReport,
  postSaveVerificationReport,
} from "../controllers/verification-report.controller.js";
import { authMiddleware } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/requireRole.middleware.js";

const MAX_VERIFICATION_FILE_SIZE = 15 * 1024 * 1024;
const ALLOWED_UPLOAD_MIMES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
  "application/octet-stream",
]);

const uploadVerificationDocument = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VERIFICATION_FILE_SIZE, files: 1 },
  fileFilter: (_req, file, callback) => {
    const normalizedMime = file.mimetype.split(";")[0]?.trim().toLowerCase() ?? "";
    if (ALLOWED_UPLOAD_MIMES.has(normalizedMime)) {
      callback(null, true);
      return;
    }
    callback(new Error("Upload a PDF, PNG, JPG, or JPEG certificate file."));
  },
});

const uploadBulkVerificationPdf = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const normalizedMime = file.mimetype.split(";")[0]?.trim().toLowerCase() ?? "";
    if (normalizedMime === "application/pdf") {
      callback(null, true);
      return;
    }
    callback(new Error("Upload exactly one PDF consolidated certificate document."));
  },
});

function handleBulkVerificationUpload(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  uploadBulkVerificationPdf.single("file")(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({
        success: false,
        message: "The consolidated PDF must be 25 MB or smaller.",
      });
      return;
    }
    res.status(400).json({
      success: false,
      message: error instanceof Error ? error.message : "The PDF could not be uploaded.",
    });
  });
}

function handleVerificationUpload(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  uploadVerificationDocument.single("file")(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({
        success: false,
        message: "Uploaded certificates must be 15 MB or smaller.",
      });
      return;
    }
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "The certificate document could not be uploaded.",
    });
  });
}

const router = Router();

router.post(
  "/bulk",
  authMiddleware,
  requireRole("verifier", "admin"),
  handleBulkVerificationUpload,
  createBulkVerification,
);
router.get(
  "/bulk",
  authMiddleware,
  requireRole("verifier", "admin"),
  listBulkVerifications,
);
router.get(
  "/bulk/:jobId",
  authMiddleware,
  requireRole("verifier", "admin"),
  getBulkVerification,
);
router.get(
  "/bulk/:jobId/items",
  authMiddleware,
  requireRole("verifier", "admin"),
  getBulkVerificationItems,
);
router.post(
  "/bulk/:jobId/retry",
  authMiddleware,
  requireRole("verifier", "admin"),
  retryBulkVerification,
);
router.get(
  "/bulk/:jobId/report.csv",
  authMiddleware,
  requireRole("verifier", "admin"),
  downloadBulkVerificationCsv,
);
router.get(
  "/bulk/:jobId/report.pdf",
  authMiddleware,
  requireRole("verifier", "admin"),
  downloadBulkVerificationPdf,
);

// Saved & shared verification reports (history, dashboard, saved, send to holder/issuer)
router.get(
  "/reports/dashboard",
  authMiddleware,
  requireRole("verifier", "issuer", "admin"),
  getVerifierDashboard,
);
router.get(
  "/reports",
  authMiddleware,
  requireRole("verifier", "issuer", "admin"),
  getVerifierReports,
);
router.post(
  "/reports",
  authMiddleware,
  requireRole("verifier", "issuer", "admin"),
  postSaveVerificationReport,
);
router.get(
  "/reports/:reportId",
  authMiddleware,
  getSingleVerificationReport,
);
router.patch(
  "/reports/:reportId/save",
  authMiddleware,
  requireRole("verifier", "issuer", "admin"),
  patchSaveVerificationReport,
);

// Authenticated verifier reference check (no OCR) & inline original PDF view
router.post(
  "/reference",
  authMiddleware,
  requireRole("verifier", "issuer", "admin"),
  verifyCertificateReference,
);
router.get(
  "/original/:certificateId/pdf",
  authMiddleware,
  requireRole("verifier", "issuer", "admin"),
  viewOriginalCertificatePdf,
);

// Authenticated document-to-original verification workflow (Phase 1)
router.get(
  "/ocr/health",
  authMiddleware,
  requireRole("verifier", "issuer", "admin"),
  getOcrHealth,
);
router.post(
  "/document",
  authMiddleware,
  requireRole("verifier", "issuer", "admin"),
  handleVerificationUpload,
  verifyUploadedDocument,
);

// Existing QR / cryptographic verification endpoints (preserved intact)
router.post("/", verifyCertificate);
router.get("/:certificateId", verifyCertificateQr);

export default router;
