import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import {
  CLAIM_PROOF_TYPES,
  CredentialLifecycleError,
  getIssuerClaimEvidenceFile,
  listActiveIssuerInstitutions,
  claimHolderDiscoveredCertificate,
  claimHolderCertificateByInstitution,
  requestInstitutionCertificateApproval,
  sendInstitutionClaimEmailOtp,
  verifyInstitutionClaimEmailOtp,
  attestAndInviteBulkImport,
  createClaimInvitation,
  createHolderShareLink,
  createRecipientRecord,
  decideClaimRequest,
  getClaimStatusForIssuer,
  getHolderCertificatePdf,
  getHolderCredential,
  getHolderStructuredCredential,
  getImportJob,
  listImportJobs,
  listHolderClaimRequests,
  listHolderCredentials,
  listHolderDiscoverableCertificates,
  listHolderInvitations,
  listHolderShareLinks,
  listIssuerClaimRequests,
  listRecipientCertificates,
  listRecipientRecords,
  listIssuerRecipientCertificateGroups,
  completeInvitationClaim,
  completeClaimCode,
  publicVerifyInvitationToken,
  requestCredentialDiscovery,
  searchHolderCertificatesByInstitution,
  sendClaimEmailOtp,
  revokeClaimInvitations,
  revokeHolderShareLink,
  updateHolderSharing,
  verifyClaimEmailOtp,
  verifyClaimCode,
  verifyInvitationToken,
  verifyRecipientContact,
  enqueueImportJob,
} from "../services/credential-lifecycle.service.js";
import { readCertificatePdf } from "../services/certificate-storage.service.js";
import {
  PdfConsolidationError,
  downloadConsolidatedBatchPdf,
  getBatchConsolidationStatus,
  listIssuerBulkImportHistory,
  retryBatchConsolidation,
} from "../services/pdf-consolidation.service.js";

const recipientSchema = z.object({
  recipientName: z.string().trim().min(1).max(255),
  institutionReference: z.string().trim().max(255).nullable().optional(),
  email: z.string().email().max(320).nullable().optional(),
  academicDetails: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).nullable().optional(),
}).strict();

const claimDecisionSchema = z.object({
  decision: z.enum(["approve", "reject"]),
  reason: z.string().trim().min(10).max(1000),
}).strict();

const claimTokenSchema = z.object({
  claimId: z.number().int().positive(),
  token: z.string().min(20).max(256),
}).strict();
const claimCodeSchema = z.object({
  code: z.string().trim().min(16).max(32),
}).strict();

const optionalEmailSchema = z.string().trim().email().max(320).optional();

const discoveryClaimSchema = z.object({
  certificateId: z.string().trim().min(1).max(100),
  email: optionalEmailSchema,
}).strict();

const discoverableEmailSchema = z.object({
  email: optionalEmailSchema,
}).strict();

const institutionDiscoverySearchSchema = z.object({
  institutionName: z.string().trim().min(1).max(255),
  holderFullName: z.string().trim().max(255).optional(),
  institutionReference: z.string().trim().min(1).max(255).optional(),
  prn: z.string().trim().min(1).max(255).optional(),
  seatNumber: z.string().trim().min(1).max(255).optional(),
  dateOfBirth: z.string().trim().min(1).max(32).optional(),
  motherName: z.string().trim().min(1).max(255).optional(),
}).strict();

const institutionDiscoveryClaimSchema = z.object({
  certificateId: z.string().trim().min(1).max(100),
  institutionName: z.string().trim().min(1).max(255),
  holderFullName: z.string().trim().max(255).optional(),
  institutionReference: z.string().trim().max(255).optional(),
  prn: z.string().trim().max(255).optional(),
  seatNumber: z.string().trim().max(255).optional(),
  dateOfBirth: z.string().trim().max(32).optional(),
  motherName: z.string().trim().max(255).optional(),
}).strict();

const institutionVerificationSchema = z.object({
  certificateId: z.string().trim().min(1).max(100),
  institutionName: z.string().trim().min(1).max(255),
  holderFullName: z.string().trim().max(255).optional(),
  institutionReference: z.string().trim().max(255).optional(),
  prn: z.string().trim().max(255).optional(),
  seatNumber: z.string().trim().max(255).optional(),
  dateOfBirth: z.string().trim().max(32).optional(),
  motherName: z.string().trim().max(255).optional(),
  otp: z.string().trim().regex(/^\d{6}$/).optional(),
}).strict();

const institutionApprovalRequestSchema = z.object({
  certificateId: z.string().trim().min(1).max(100),
  institutionName: z.string().trim().min(1).max(255),
  holderFullName: z.string().trim().max(255).optional(),
  institutionReference: z.string().trim().max(255).optional(),
  prn: z.string().trim().max(255).optional(),
  seatNumber: z.string().trim().max(255).optional(),
  dateOfBirth: z.string().trim().max(32).optional(),
  motherName: z.string().trim().max(255).optional(),
  proofType: z.enum(CLAIM_PROOF_TYPES),
  note: z.string().trim().max(500).optional(),
}).strict();

const discoverySchema = z.object({
  institutionName: z.string().trim().min(1).max(255),
  institutionReference: z.string().trim().min(1).max(255),
}).strict();

const claimEmailOtpSendSchema = z.object({
  email: optionalEmailSchema,
  claimId: z.number().int().positive().optional(),
  invitationToken: z.string().min(20).max(256).optional(),
}).strict();

const claimEmailOtpSchema = z.object({
  otp: z.string().regex(/^\d{6}$/),
  email: optionalEmailSchema,
  claimId: z.number().int().positive().optional(),
  invitationToken: z.string().min(20).max(256).optional(),
}).strict();

const sharingSchema = z.object({
  visibility: z.enum(["public", "unlisted", "private"]),
  pdfDownloadPolicy: z.enum(["private", "link", "public"]),
  showRecipientName: z.boolean(),
  allowStructuredExport: z.boolean(),
}).strict();

const shareLinkSchema = z.object({
  expiresInDays: z.number().int().min(1).max(30),
  allowPdfDownload: z.boolean(),
}).strict();

const importSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128),
  rows: z.array(z.record(z.string(), z.string().nullable())).min(1).max(500),
}).strict();
const bulkAttestationSchema = z.object({
  confirmation: z.literal(true),
  evidence: z.string().trim().min(10).max(1000),
}).strict();
const invitationIntentSchema = z.object({
  intent: z.enum(["send", "resend"]).optional(),
}).strict();

function clerkUserId(res: Response) {
  const id = res.locals.clerkUserId;
  if (!id) throw new CredentialLifecycleError("Authentication required.", 401);
  return id;
}

function handleError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof CredentialLifecycleError || error instanceof PdfConsolidationError) {
    res.status(error.statusCode).json({ success: false, message: error.message });
  } else {
    next(error);
  }
}

export async function createRecipient(req: Request, res: Response, next: NextFunction) {
  const parsed = recipientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Recipient details are invalid." });
    return;
  }
  try {
    const recipient = await createRecipientRecord(clerkUserId(res), {
      recipientName: parsed.data.recipientName,
      institutionReference: parsed.data.institutionReference ?? null,
      email: parsed.data.email ?? null,
      academicDetails: parsed.data.academicDetails ?? null,
    });
    res.status(201).json({ success: true, data: { recipient } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function listRecipients(req: Request, res: Response, next: NextFunction) {
  try {
    const recipients = await listRecipientRecords(
      clerkUserId(res),
      typeof req.query.search === "string" ? req.query.search : undefined,
    );
    res.json({ success: true, data: { recipients } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getRecipientCertificates(req: Request, res: Response, next: NextFunction) {
  const recipientId = Number(req.params.recipientId);
  if (!Number.isSafeInteger(recipientId) || recipientId < 1) {
    res.status(400).json({ success: false, message: "Recipient ID is invalid." });
    return;
  }
  try {
    const certs = await listRecipientCertificates(clerkUserId(res), recipientId);
    res.json({ success: true, data: { certificates: certs } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getRecipientCertificateGroups(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const groups = await listIssuerRecipientCertificateGroups(clerkUserId(res));
    res.json({ success: true, data: groups });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function attestAndInviteImport(req: Request, res: Response, next: NextFunction) {
  const jobId = Number(req.params.jobId);
  const parsed = bulkAttestationSchema.safeParse(req.body);
  if (!Number.isSafeInteger(jobId) || jobId < 1 || !parsed.success) {
    res.status(400).json({
      success: false,
      message: "Bulk email attestation details are invalid.",
    });
    return;
  }
  try {
    const result = await attestAndInviteBulkImport(
      clerkUserId(res),
      jobId,
      parsed.data.evidence,
    );
    res.status(202).json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function markRecipientContactVerified(req: Request, res: Response, next: NextFunction) {
  const confirmation = z.object({
    confirmation: z.literal(true),
    evidence: z.string().trim().min(10).max(1000),
  }).strict().safeParse(req.body);
  if (!confirmation.success) {
    res.status(400).json({ success: false, message: "Explicit verification evidence is required." });
    return;
  }
  try {
    const result = await verifyRecipientContact(
      clerkUserId(res),
      Number(req.params.recipientId),
      confirmation.data.evidence,
    );
    res.json({ success: true, data: { recipient: result } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function queueClaimInvitation(req: Request, res: Response, next: NextFunction) {
  const parsed = invitationIntentSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Invitation intent must be send or resend.",
    });
    return;
  }
  try {
    const result = await createClaimInvitation(
      clerkUserId(res),
      String(req.params.certificateId ?? ""),
      parsed.data.intent,
    );
    res.status(202).json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getClaimDeliveryStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const status = await getClaimStatusForIssuer(
      clerkUserId(res),
      String(req.params.certificateId ?? ""),
    );
    res.json({ success: true, data: { status } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function revokeInvitations(req: Request, res: Response, next: NextFunction) {
  try {
    await revokeClaimInvitations(
      clerkUserId(res),
      String(req.params.certificateId ?? ""),
    );
    res.json({ success: true });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getIssuerClaimRequests(req: Request, res: Response, next: NextFunction) {
  try {
    const claims = await listIssuerClaimRequests(clerkUserId(res));
    res.json({ success: true, data: { claims } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getIssuerClaimEvidenceController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const claimId = Number(req.params.claimId);
  const fileId = Number(req.params.fileId);
  if (!Number.isSafeInteger(claimId) || claimId < 1 || !Number.isSafeInteger(fileId) || fileId < 1) {
    res.status(400).json({ success: false, message: "Supporting proof URL is invalid." });
    return;
  }
  try {
    const evidence = await getIssuerClaimEvidenceFile(clerkUserId(res), claimId, fileId);
    const safeDispositionName = evidence.fileName.replace(/["\\\r\n]/g, "_");
    res
      .set("X-Content-Type-Options", "nosniff")
      .set("Cache-Control", "private, no-store")
      .set("Content-Disposition", `inline; filename="${safeDispositionName}"`)
      .type(evidence.mimeType)
      .send(evidence.contents);
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function decideIssuerClaim(req: Request, res: Response, next: NextFunction) {
  const parsed = claimDecisionSchema.safeParse(req.body);
  const claimId = Number(req.params.claimId);
  if (!parsed.success || !Number.isSafeInteger(claimId) || claimId < 1) {
    res.status(400).json({ success: false, message: "Claim decision is invalid." });
    return;
  }
  try {
    const result = await decideClaimRequest(
      clerkUserId(res),
      claimId,
      parsed.data.decision,
      parsed.data.reason,
    );
    res.json({ success: true, data: { claim: result } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function discoverCredentials(req: Request, res: Response, next: NextFunction) {
  const parsed = discoverySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Discovery request is invalid." });
    return;
  }
  try {
    const result = await requestCredentialDiscovery(clerkUserId(res), parsed.data);
    res.status(202).json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function verifyClaim(req: Request, res: Response, next: NextFunction) {
  const parsed = claimTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Claim invitation details are invalid." });
    return;
  }
  try {
    const result = await verifyInvitationToken(
      clerkUserId(res),
      parsed.data.claimId,
      parsed.data.token,
    );
    res.json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function publicVerifyClaimInvitation(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const parsed = claimTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Claim invitation details are invalid." });
    return;
  }
  try {
    const result = await publicVerifyInvitationToken(
      parsed.data.claimId,
      parsed.data.token,
    );
    res.json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function completeClaim(req: Request, res: Response, next: NextFunction) {
  const parsed = claimTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Claim invitation details are invalid." });
    return;
  }
  try {
    const result = await completeInvitationClaim(
      clerkUserId(res),
      parsed.data.claimId,
      parsed.data.token,
    );
    res.json({ success: true, data: { claim: result } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function verifyClaimCodeController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const parsed = claimCodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Claim code is invalid." });
    return;
  }
  try {
    const result = await verifyClaimCode(clerkUserId(res), parsed.data.code);
    res.json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function completeClaimCodeController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const parsed = claimCodeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Claim code is invalid." });
    return;
  }
  try {
    const result = await completeClaimCode(clerkUserId(res), parsed.data.code);
    res.json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function holderCredentials(req: Request, res: Response, next: NextFunction) {
  try {
    const credentials = await listHolderCredentials(clerkUserId(res));
    res.json({ success: true, data: { credentials } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function holderClaimRequests(req: Request, res: Response, next: NextFunction) {
  try {
    const claims = await listHolderClaimRequests(clerkUserId(res));
    res.json({ success: true, data: { claims } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function sendHolderClaimEmailOtp(req: Request, res: Response, next: NextFunction) {
  const parsed = claimEmailOtpSendSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Email address is invalid." });
    return;
  }
  try {
    const result = await sendClaimEmailOtp(
      clerkUserId(res),
      parsed.data.email,
      parsed.data.claimId,
      parsed.data.invitationToken,
    );
    res.json({
      success: true,
      data: { message: result.message, maskedEmail: result.maskedEmail },
    });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function verifyHolderClaimEmailOtp(req: Request, res: Response, next: NextFunction) {
  const parsed = claimEmailOtpSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "OTP must be exactly six digits." });
    return;
  }
  try {
    const result = await verifyClaimEmailOtp(
      clerkUserId(res),
      parsed.data.otp,
      parsed.data.email,
      parsed.data.claimId,
      parsed.data.invitationToken,
    );
    res.json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function holderInvitations(req: Request, res: Response, next: NextFunction) {
  try {
    const invitations = await listHolderInvitations(clerkUserId(res));
    res.json({ success: true, data: { invitations } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function holderDiscoverableCertificates(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const parsed = discoverableEmailSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Email address is invalid.",
    });
    return;
  }
  try {
    const certificates = await listHolderDiscoverableCertificates(
      clerkUserId(res),
      parsed.data.email,
    );
    res.json({ success: true, data: { certificates } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function claimHolderDiscoveredCertificateController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const parsed = discoveryClaimSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Certificate ID is invalid." });
    return;
  }
  try {
    const result = await claimHolderDiscoveredCertificate(
      clerkUserId(res),
      parsed.data.certificateId,
      parsed.data.email,
    );
    res.json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function activeIssuerInstitutionsController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const institutions = await listActiveIssuerInstitutions();
    res.json({ success: true, data: { institutions } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function searchHolderCertificatesByInstitutionController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const parsed = institutionDiscoverySearchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Institution and valid identification details are required.",
    });
    return;
  }
  try {
    const certificates = await searchHolderCertificatesByInstitution(
      clerkUserId(res),
      parsed.data.institutionName,
      parsed.data.holderFullName ?? "",
      {
        institutionReference: parsed.data.institutionReference,
        prn: parsed.data.prn,
        seatNumber: parsed.data.seatNumber,
        dateOfBirth: parsed.data.dateOfBirth,
        motherName: parsed.data.motherName,
      },
    );
    res.json({ success: true, data: { certificates } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function claimHolderCertificateByInstitutionController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const parsed = institutionDiscoveryClaimSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Institution, holder name, and certificate ID are required.",
    });
    return;
  }
  try {
    const result = await claimHolderCertificateByInstitution(
      clerkUserId(res),
      parsed.data.certificateId,
      parsed.data.institutionName,
      parsed.data.holderFullName ?? "",
      {
        institutionReference: parsed.data.institutionReference,
        prn: parsed.data.prn,
        seatNumber: parsed.data.seatNumber,
        dateOfBirth: parsed.data.dateOfBirth,
        motherName: parsed.data.motherName,
      },
    );
    res.json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function sendInstitutionClaimEmailOtpController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const parsed = institutionVerificationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Certificate identification is invalid." });
    return;
  }
  try {
    const result = await sendInstitutionClaimEmailOtp(
      clerkUserId(res),
      parsed.data.certificateId,
      parsed.data.institutionName,
      parsed.data.holderFullName ?? "",
      {
        institutionReference: parsed.data.institutionReference,
        prn: parsed.data.prn,
        seatNumber: parsed.data.seatNumber,
        dateOfBirth: parsed.data.dateOfBirth,
        motherName: parsed.data.motherName,
      },
    );
    res.json({ success: true, data: { message: result.message, maskedEmail: result.maskedEmail } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function verifyInstitutionClaimEmailOtpController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const parsed = institutionVerificationSchema.safeParse(req.body);
  if (!parsed.success || !parsed.data.otp) {
    res.status(400).json({ success: false, message: "OTP must be exactly six digits." });
    return;
  }
  try {
    const result = await verifyInstitutionClaimEmailOtp(
      clerkUserId(res),
      parsed.data.certificateId,
      parsed.data.institutionName,
      parsed.data.holderFullName ?? "",
      {
        institutionReference: parsed.data.institutionReference,
        prn: parsed.data.prn,
        seatNumber: parsed.data.seatNumber,
        dateOfBirth: parsed.data.dateOfBirth,
        motherName: parsed.data.motherName,
      },
      parsed.data.otp,
    );
    res.json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function requestInstitutionCertificateApprovalController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const body = req.body as Record<string, unknown> | undefined;
  const parsed = institutionApprovalRequestSchema.safeParse({
    certificateId: body?.certificateId,
    institutionName: body?.institutionName,
    holderFullName: body?.holderFullName || undefined,
    institutionReference: body?.institutionReference || undefined,
    prn: body?.prn || undefined,
    seatNumber: body?.seatNumber || undefined,
    dateOfBirth: body?.dateOfBirth || undefined,
    motherName: body?.motherName || undefined,
    proofType: body?.proofType,
    note: body?.note || undefined,
  });
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Certificate identification and supporting proof type are required.",
    });
    return;
  }
  if (!req.file) {
    res.status(400).json({
      success: false,
      message: "Upload a supporting proof document (PDF or image) to submit your request.",
    });
    return;
  }
  try {
    const result = await requestInstitutionCertificateApproval(
      clerkUserId(res),
      parsed.data.certificateId,
      parsed.data.institutionName,
      parsed.data.holderFullName ?? "",
      {
        institutionReference: parsed.data.institutionReference,
        prn: parsed.data.prn,
        seatNumber: parsed.data.seatNumber,
        dateOfBirth: parsed.data.dateOfBirth,
        motherName: parsed.data.motherName,
      },
      {
        proofType: parsed.data.proofType,
        note: parsed.data.note,
        file: {
          buffer: req.file.buffer,
          originalName: req.file.originalname,
        },
      },
    );
    res.status(202).json({ success: true, data: result });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function holderCredentialDetail(req: Request, res: Response, next: NextFunction) {
  try {
    const credential = await getHolderCredential(
      clerkUserId(res),
      String(req.params.certificateId ?? ""),
    );
    res.json({ success: true, data: { credential } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function updateSharingSettings(req: Request, res: Response, next: NextFunction) {
  const parsed = sharingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Sharing settings are invalid." });
    return;
  }
  try {
    const settings = await updateHolderSharing(
      clerkUserId(res),
      String(req.params.certificateId ?? ""),
      parsed.data,
    );
    res.json({ success: true, data: { settings } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function createShareLink(req: Request, res: Response, next: NextFunction) {
  const parsed = shareLinkSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Share-link settings are invalid." });
    return;
  }
  try {
    const link = await createHolderShareLink(
      clerkUserId(res),
      String(req.params.certificateId ?? ""),
      parsed.data.expiresInDays,
      parsed.data.allowPdfDownload,
    );
    res.status(201).json({ success: true, data: { link } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function holderShareLinks(req: Request, res: Response, next: NextFunction) {
  try {
    const links = await listHolderShareLinks(
      clerkUserId(res),
      String(req.params.certificateId ?? ""),
    );
    res.json({ success: true, data: { links } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function revokeShareLink(req: Request, res: Response, next: NextFunction) {
  const linkId = Number(req.params.linkId);
  if (!Number.isSafeInteger(linkId) || linkId < 1) {
    res.status(400).json({ success: false, message: "Share link is invalid." });
    return;
  }
  try {
    await revokeHolderShareLink(
      clerkUserId(res),
      String(req.params.certificateId ?? ""),
      linkId,
    );
    res.json({ success: true });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function downloadHolderPdf(req: Request, res: Response, next: NextFunction) {
  try {
    const certificate = await getHolderCertificatePdf(
      clerkUserId(res),
      String(req.params.certificateId ?? ""),
    );
    const pdf = await readCertificatePdf(certificate.storageKey, certificate.certificateHash);
    res.type("application/pdf").attachment(`${certificate.certificateId}.pdf`).send(pdf);
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function exportHolderCredential(req: Request, res: Response, next: NextFunction) {
  try {
    const credential = await getHolderStructuredCredential(
      clerkUserId(res),
      String(req.params.certificateId ?? ""),
    );
    res.set("Content-Disposition", `attachment; filename="${String(req.params.certificateId)}.json"`);
    res.type("application/ld+json").json(credential);
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function createImportJob(req: Request, res: Response, next: NextFunction) {
  const parsed = importSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Import job details are invalid." });
    return;
  }
  try {
    const userId = clerkUserId(res);
    const queued = await enqueueImportJob(
      userId,
      parsed.data.idempotencyKey,
      parsed.data.rows,
    );
    const job = await getImportJob(userId, queued.id);
    res.status(202).json({ success: true, data: { job } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function listActiveImportJobs(_req: Request, res: Response, next: NextFunction) {
  try {
    const jobs = await listImportJobs(clerkUserId(res));
    res.json({ success: true, data: { jobs } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function readImportJob(req: Request, res: Response, next: NextFunction) {
  const jobId = Number(req.params.jobId);
  if (!Number.isSafeInteger(jobId) || jobId < 1) {
    res.status(400).json({ success: false, message: "Import job ID is invalid." });
    return;
  }
  try {
    const job = await getImportJob(clerkUserId(res), jobId);
    res.json({ success: true, data: { job } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function listBulkImportHistory(req: Request, res: Response, next: NextFunction) {
  try {
    const batches = await listIssuerBulkImportHistory(clerkUserId(res), req.query.limit);
    res.json({ success: true, data: { batches } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function readImportJobConsolidation(req: Request, res: Response, next: NextFunction) {
  const jobId = Number(req.params.jobId);
  if (!Number.isSafeInteger(jobId) || jobId < 1) {
    res.status(400).json({ success: false, message: "Import job ID is invalid." });
    return;
  }
  try {
    const consolidation = await getBatchConsolidationStatus(clerkUserId(res), jobId);
    res.json({ success: true, data: { consolidation } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function downloadImportJobConsolidatedPdf(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const jobId = Number(req.params.jobId);
  if (!Number.isSafeInteger(jobId) || jobId < 1) {
    res.status(400).json({ success: false, message: "Import job ID is invalid." });
    return;
  }
  try {
    const { filename, pdf } = await downloadConsolidatedBatchPdf(clerkUserId(res), jobId);
    res
      .status(200)
      .set("Cache-Control", "private, no-store")
      .type("application/pdf")
      .attachment(filename)
      .send(pdf);
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function retryImportJobConsolidation(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const jobId = Number(req.params.jobId);
  if (!Number.isSafeInteger(jobId) || jobId < 1) {
    res.status(400).json({ success: false, message: "Import job ID is invalid." });
    return;
  }
  try {
    const result = await retryBatchConsolidation(clerkUserId(res), jobId);
    res.status(result.alreadyCompleted ? 200 : 202).json({
      success: true,
      data: result,
    });
  } catch (error) {
    handleError(error, res, next);
  }
}
