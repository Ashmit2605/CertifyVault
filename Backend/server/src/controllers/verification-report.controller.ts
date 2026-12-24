import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import {
  getVerificationReportDetail,
  getVerifierDashboardData,
  listHolderVerificationReports,
  listIssuerVerificationAlerts,
  listVerifierReports,
  saveAndShareVerificationReport,
  toggleSavedVerificationReport,
  updateIssuerVerificationAlertStatus,
  VerificationReportError,
} from "../services/verification-report.service.js";

const saveReportSchema = z.object({
  verificationMode: z.enum(["ocr_document", "reference_lookup", "qr_signed"]),
  certificateId: z.string().trim().max(100).nullable().optional(),
  status: z.string().trim().min(1).max(40),
  overallOutcome: z.string().trim().min(1).max(32),
  authenticityScore: z.number().min(0).max(100).nullable().optional(),
  riskScore: z.number().min(0).max(100).nullable().optional(),
  studentName: z.string().trim().max(255).nullable().optional(),
  certificateTitle: z.string().trim().max(255).nullable().optional(),
  institutionName: z.string().trim().max(255).nullable().optional(),
  verifierNote: z.string().trim().max(2000).nullable().optional(),
  reportJson: z.record(z.string(), z.unknown()),
  sendTo: z.enum(["none", "holder", "issuer", "both"]).default("none"),
  isSaved: z.boolean().optional(),
});

const toggleSaveSchema = z.object({
  isSaved: z.boolean(),
});

const issuerStatusSchema = z.object({
  issuerStatus: z.enum(["open", "reviewed", "resolved"]),
});

function getClerkId(res: Response): string {
  const clerkUserId = res.locals.clerkUserId;
  if (!clerkUserId) {
    throw new VerificationReportError("Authentication required.", 401);
  }
  return clerkUserId;
}

function handleError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof VerificationReportError) {
    res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
    return;
  }
  next(error);
}

export async function postSaveVerificationReport(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const parsed = saveReportSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Verification report payload is invalid.",
      errors: parsed.error.flatten().fieldErrors,
    });
    return;
  }
  try {
    const data = await saveAndShareVerificationReport(getClerkId(res), {
      verificationMode: parsed.data.verificationMode,
      certificateId: parsed.data.certificateId ?? null,
      status: parsed.data.status,
      overallOutcome: parsed.data.overallOutcome,
      authenticityScore: parsed.data.authenticityScore ?? null,
      riskScore: parsed.data.riskScore ?? null,
      studentName: parsed.data.studentName ?? null,
      certificateTitle: parsed.data.certificateTitle ?? null,
      institutionName: parsed.data.institutionName ?? null,
      verifierNote: parsed.data.verifierNote ?? null,
      reportJson: parsed.data.reportJson,
      sendTo: parsed.data.sendTo,
      ...(parsed.data.isSaved !== undefined ? { isSaved: parsed.data.isSaved } : {}),
    });
    res.status(201).json({ success: true, data });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getVerifierReports(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await listVerifierReports(getClerkId(res), {
      ...(typeof req.query.search === "string" ? { search: req.query.search } : {}),
      ...(typeof req.query.status === "string" ? { status: req.query.status } : {}),
      savedOnly: String(req.query.savedOnly ?? "").toLowerCase() === "true",
      page: req.query.page,
      pageSize: req.query.pageSize,
    });
    res.json({ success: true, data });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getVerifierDashboard(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const data = await getVerifierDashboardData(getClerkId(res));
    res.json({ success: true, data });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function patchSaveVerificationReport(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const reportId = Number(req.params.reportId);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    res.status(400).json({ success: false, message: "Invalid report ID." });
    return;
  }
  const parsed = toggleSaveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid save payload." });
    return;
  }
  try {
    const report = await toggleSavedVerificationReport(
      getClerkId(res),
      reportId,
      parsed.data.isSaved,
    );
    res.json({ success: true, data: { report } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getSingleVerificationReport(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const reportId = Number(req.params.reportId);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    res.status(400).json({ success: false, message: "Invalid report ID." });
    return;
  }
  try {
    const report = await getVerificationReportDetail(getClerkId(res), reportId);
    res.json({ success: true, data: { report } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getIssuerVerifierAlerts(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const alerts = await listIssuerVerificationAlerts(getClerkId(res));
    res.json({ success: true, data: { alerts } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function patchIssuerVerifierAlertStatus(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const reportId = Number(req.params.reportId);
  if (!Number.isInteger(reportId) || reportId <= 0) {
    res.status(400).json({ success: false, message: "Invalid report ID." });
    return;
  }
  const parsed = issuerStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid alert status." });
    return;
  }
  try {
    const report = await updateIssuerVerificationAlertStatus(
      getClerkId(res),
      reportId,
      parsed.data.issuerStatus,
    );
    res.json({ success: true, data: { report } });
  } catch (error) {
    handleError(error, res, next);
  }
}

export async function getHolderVerifierReports(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const reports = await listHolderVerificationReports(getClerkId(res));
    res.json({ success: true, data: { reports } });
  } catch (error) {
    handleError(error, res, next);
  }
}

