import { Router } from "express";
import {
  getIssuerAuditLogs,
  getIssuerStats,
} from "../controllers/issuer.controller.js";
import { authMiddleware } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/requireRole.middleware.js";
import {
  createImportJob,
  createRecipient,
  attestAndInviteImport,
  decideIssuerClaim,
  downloadImportJobConsolidatedPdf,
  getClaimDeliveryStatus,
  getIssuerClaimEvidenceController,
  getIssuerClaimRequests,
  getRecipientCertificates,
  getRecipientCertificateGroups,
  listActiveImportJobs,
  listBulkImportHistory,
  listRecipients,
  markRecipientContactVerified,
  queueClaimInvitation,
  readImportJob,
  readImportJobConsolidation,
  retryImportJobConsolidation,
  revokeInvitations,
} from "../controllers/credential-lifecycle.controller.js";
import { getAnalytics } from "../controllers/analytics.controller.js";
import express from "express";
import {
  createIssuerTemplate,
  deleteIssuerTemplate,
  duplicateIssuerTemplate,
  extractIssuerTemplateOcrFields,
  getIssuerTemplate,
  listIssuerTemplates,
  updateIssuerTemplate,
  uploadIssuerTemplateAsset,
  downloadIssuerTemplateAsset,
  previewIssuerTemplate,
} from "../controllers/template.controller.js";
import {
  getIssuerIssue,
  getIssuerIssues,
  patchIssuerIssueStatus,
} from "../controllers/issues.controller.js";
import {
  getIssuerVerifierAlerts,
  patchIssuerVerifierAlertStatus,
} from "../controllers/verification-report.controller.js";

const router = Router();

router.use(authMiddleware, requireRole("issuer"));
router.get("/dashboard/stats", getIssuerStats);
router.get("/analytics", getAnalytics);
router.get("/audit-logs", getIssuerAuditLogs);
router.get("/verifier-alerts", getIssuerVerifierAlerts);
router.patch("/verifier-alerts/:reportId/status", patchIssuerVerifierAlertStatus);
router.get("/issues", getIssuerIssues);
router.get("/issues/:issueId", getIssuerIssue);
router.patch("/issues/:issueId/status", patchIssuerIssueStatus);
router.get("/recipients", listRecipients);
router.get("/recipient-certificates", getRecipientCertificateGroups);
router.post("/recipients", createRecipient);
router.post("/recipients/:recipientId/verify-contact", markRecipientContactVerified);
router.get("/recipients/:recipientId/certificates", getRecipientCertificates);
router.get("/claim-requests", getIssuerClaimRequests);
router.get("/claim-requests/:claimId/evidence/:fileId", getIssuerClaimEvidenceController);
router.post("/claim-requests/:claimId/decision", decideIssuerClaim);
router.post("/credentials/:certificateId/invitations", queueClaimInvitation);
router.get("/credentials/:certificateId/invitations", getClaimDeliveryStatus);
router.delete("/credentials/:certificateId/invitations", revokeInvitations);
router.get("/import-jobs", listActiveImportJobs);
router.get("/import-jobs/history", listBulkImportHistory);
router.post("/import-jobs", createImportJob);
router.post("/import-jobs/:jobId/attest-and-invite", attestAndInviteImport);
router.get("/import-jobs/:jobId/consolidation", readImportJobConsolidation);
router.get("/import-jobs/:jobId/consolidated/download", downloadImportJobConsolidatedPdf);
router.post("/import-jobs/:jobId/consolidation/retry", retryImportJobConsolidation);
router.get("/import-jobs/:jobId", readImportJob);
router.get("/templates", listIssuerTemplates);
router.post("/templates", createIssuerTemplate);
router.post(
  "/templates/extract-ocr-fields",
  express.raw({ type: ["application/pdf"], limit: "10mb" }),
  extractIssuerTemplateOcrFields,
);
router.get("/templates/:id", getIssuerTemplate);
router.put("/templates/:id", updateIssuerTemplate);
router.delete("/templates/:id", deleteIssuerTemplate);
router.post("/templates/:id/duplicate", duplicateIssuerTemplate);
router.post("/templates/:id/assets", express.raw({ type: ["application/pdf", "image/png", "image/jpeg"], limit: "10mb" }), uploadIssuerTemplateAsset);
router.get("/templates/:id/assets/:assetId", downloadIssuerTemplateAsset);
router.post("/templates/:id/preview", previewIssuerTemplate);

export default router;
