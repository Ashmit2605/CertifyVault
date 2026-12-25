import { Router } from "express";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import {
  createShareLink,
  downloadHolderPdf,
  exportHolderCredential,
  claimHolderDiscoveredCertificateController,
  claimHolderCertificateByInstitutionController,
  activeIssuerInstitutionsController,
  holderClaimRequests,
  holderCredentialDetail,
  holderCredentials,
  holderDiscoverableCertificates,
  holderInvitations,
  searchHolderCertificatesByInstitutionController,
  holderShareLinks,
  revokeShareLink,
  sendHolderClaimEmailOtp,
  updateSharingSettings,
  verifyHolderClaimEmailOtp,
  sendInstitutionClaimEmailOtpController,
  verifyInstitutionClaimEmailOtpController,
  requestInstitutionCertificateApprovalController,
} from "../controllers/credential-lifecycle.controller.js";
import { authMiddleware } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/requireRole.middleware.js";
import {
  deletePasskey,
  finishPasskeyAuthentication,
  finishPasskeyRegistration,
  listPasskeys,
  startPasskeyAuthentication,
  startPasskeyRegistration,
} from "../controllers/passkey.controller.js";
import { getHolderVerifierReports } from "../controllers/verification-report.controller.js";

const MAX_CLAIM_PROOF_SIZE = 10 * 1024 * 1024;
const uploadClaimProofFile = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_CLAIM_PROOF_SIZE, files: 1 },
  fileFilter: (_req, file, callback) => {
    if (file.mimetype === "application/pdf" || file.mimetype.startsWith("image/")) {
      callback(null, true);
      return;
    }
    callback(new Error("Upload a PDF or image file as supporting proof."));
  },
});

function handleClaimProofUpload(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  uploadClaimProofFile.single("file")(req, res, (error: unknown) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      res.status(413).json({
        success: false,
        message: "Supporting proof must be 10 MB or smaller.",
      });
      return;
    }
    res.status(400).json({
      success: false,
      message:
        error instanceof Error
          ? error.message
          : "The supporting proof file could not be uploaded.",
    });
  });
}

const router = Router();
router.use(authMiddleware, requireRole("holder"));

router.get("/credentials", holderCredentials);
router.get("/verification-reports", getHolderVerifierReports);
router.get("/credential-invitations", holderInvitations);
router.get("/certificate-discovery", holderDiscoverableCertificates);
router.get("/certificate-discovery/institutions", activeIssuerInstitutionsController);
router.post("/certificate-discovery/claim", claimHolderDiscoveredCertificateController);
router.post(
  "/certificate-discovery/institution-search",
  searchHolderCertificatesByInstitutionController,
);
router.post(
  "/certificate-discovery/institution-claim",
  claimHolderCertificateByInstitutionController,
);
router.post(
  "/certificate-discovery/institution-email-otp/send",
  sendInstitutionClaimEmailOtpController,
);
router.post(
  "/certificate-discovery/institution-email-otp/verify",
  verifyInstitutionClaimEmailOtpController,
);
router.post(
  "/certificate-discovery/institution-request",
  handleClaimProofUpload,
  requestInstitutionCertificateApprovalController,
);
router.get("/claim-requests", holderClaimRequests);
router.post("/claim-email-otp/send", sendHolderClaimEmailOtp);
router.post("/claim-email-otp/verify", verifyHolderClaimEmailOtp);
router.get("/credentials/:certificateId", holderCredentialDetail);
router.get("/credentials/:certificateId/sharing", holderCredentialDetail);
router.patch("/credentials/:certificateId/sharing", updateSharingSettings);
router.get("/credentials/:certificateId/pdf", downloadHolderPdf);
router.get("/credentials/:certificateId/export", exportHolderCredential);
router.post("/credentials/:certificateId/share-links", createShareLink);
router.get("/credentials/:certificateId/share-links", holderShareLinks);
router.delete(
  "/credentials/:certificateId/share-links/:linkId",
  revokeShareLink,
);
router.get("/passkeys", listPasskeys);
router.post("/passkeys/registration/options", startPasskeyRegistration);
router.post("/passkeys/registration/verify", finishPasskeyRegistration);
router.post("/passkeys/authentication/options", startPasskeyAuthentication);
router.post("/passkeys/authentication/verify", finishPasskeyAuthentication);
router.delete("/passkeys/:authenticatorId", deletePasskey);

export default router;
