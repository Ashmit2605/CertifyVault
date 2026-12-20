import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import {
  ISSUE_TYPE_VALUES,
  IssueServiceError,
  changeIssuerIssueStatus,
  createHolderIssue,
  downloadIssueAttachment,
  getHolderIssueDetail,
  getIssuerIssueDetail,
  getIssueOwnerId,
  listHolderIssueCertificates,
  listHolderIssues,
  listIssuerIssues,
  listIssueTypes,
} from "../services/issues.service.js";

const issueStatusValues = ["NEW", "UNDER_REVIEW", "RESOLVED", "DECLINED"] as const;
const createIssueSchema = z.object({
  certificateId: z.string().trim().min(1).max(100),
  issueType: z.enum(ISSUE_TYPE_VALUES),
  description: z.string().trim().min(1).max(500),
}).strict();

const issuerListSchema = z.object({
  status: z.enum(issueStatusValues).optional(),
  category: z.enum(ISSUE_TYPE_VALUES).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(8),
}).strict();

const statusChangeSchema = z.object({
  status: z.enum(issueStatusValues),
  note: z.string().trim().max(500).optional(),
}).strict();

function getClerkUserId(res: Response): string | null {
  const clerkUserId = res.locals.clerkUserId;
  return typeof clerkUserId === "string" && clerkUserId ? clerkUserId : null;
}

function parseId(value: unknown) {
  const parsed = z.coerce.number().int().positive().safeParse(value);
  return parsed.success ? parsed.data : null;
}

function handleIssueError(
  error: unknown,
  res: Response,
  next: NextFunction,
) {
  if (error instanceof IssueServiceError) {
    res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
    return;
  }
  next(error);
}

export async function getIssueTypeOptions(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    res.json({ success: true, data: { types: await listIssueTypes() } });
  } catch (error) {
    handleIssueError(error, res, next);
  }
}

export async function getHolderIssueCertificates(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = getClerkUserId(res);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  try {
    const certificates = await listHolderIssueCertificates(clerkUserId);
    res.json({ success: true, data: { certificates } });
  } catch (error) {
    handleIssueError(error, res, next);
  }
}

export async function postHolderIssue(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = getClerkUserId(res);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  const parsed = createIssueSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      success: false,
      message: "Certificate, issue type, and a description of up to 500 characters are required.",
    });
    return;
  }

  try {
    const issue = await createHolderIssue(clerkUserId, {
      ...parsed.data,
      ...(req.file
        ? { file: { buffer: req.file.buffer, originalName: req.file.originalname } }
        : {}),
    });
    res.status(201).json({ success: true, data: { issue } });
  } catch (error) {
    handleIssueError(error, res, next);
  }
}

export async function getHolderIssues(
  _req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = getClerkUserId(res);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  try {
    const issues = await listHolderIssues(clerkUserId);
    res.json({ success: true, data: { issues } });
  } catch (error) {
    handleIssueError(error, res, next);
  }
}

export async function getIssuerIssues(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = getClerkUserId(res);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  const parsed = issuerListSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Issue filters are invalid." });
    return;
  }
  try {
    const result = await listIssuerIssues(clerkUserId, {
      page: parsed.data.page,
      pageSize: parsed.data.pageSize,
      ...(parsed.data.status ? { status: parsed.data.status } : {}),
      ...(parsed.data.category ? { category: parsed.data.category } : {}),
      ...(parsed.data.search ? { search: parsed.data.search } : {}),
    });
    res.json({ success: true, data: result });
  } catch (error) {
    handleIssueError(error, res, next);
  }
}

export async function getIssuerIssue(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = getClerkUserId(res);
  const issueId = parseId(req.params.issueId);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  if (!issueId) {
    res.status(400).json({ success: false, message: "Issue ID is invalid." });
    return;
  }
  try {
    const issuerId = await getIssueOwnerId(clerkUserId);
    const issue = await getIssuerIssueDetail(issueId, issuerId);
    res.json({ success: true, data: { issue } });
  } catch (error) {
    handleIssueError(error, res, next);
  }
}

export async function patchIssuerIssueStatus(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = getClerkUserId(res);
  const issueId = parseId(req.params.issueId);
  const parsed = statusChangeSchema.safeParse(req.body);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  if (!issueId || !parsed.success) {
    res.status(400).json({ success: false, message: "Issue status update is invalid." });
    return;
  }
  try {
    const issue = await changeIssuerIssueStatus(
      clerkUserId,
      issueId,
      parsed.data.status,
      parsed.data.note || undefined,
    );
    res.json({ success: true, data: { issue } });
  } catch (error) {
    handleIssueError(error, res, next);
  }
}

export async function getIssueAttachment(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = getClerkUserId(res);
  const issueId = parseId(req.params.issueId);
  const fileId = parseId(req.params.fileId);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  if (!issueId || !fileId) {
    res.status(400).json({ success: false, message: "Attachment URL is invalid." });
    return;
  }
  try {
    const attachment = await downloadIssueAttachment(
      clerkUserId,
      issueId,
      fileId,
    );
    res
      .set("X-Content-Type-Options", "nosniff")
      .set("Cache-Control", "private, no-store")
      .attachment(attachment.fileName)
      .type(attachment.mimeType)
      .send(attachment.contents);
  } catch (error) {
    handleIssueError(error, res, next);
  }
}

export async function getHolderIssue(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const clerkUserId = getClerkUserId(res);
  const issueId = parseId(req.params.issueId);
  if (!clerkUserId) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }
  if (!issueId) {
    res.status(400).json({ success: false, message: "Issue ID is invalid." });
    return;
  }
  try {
    const holderId = await getIssueOwnerId(clerkUserId);
    const issue = await getHolderIssueDetail(issueId, holderId);
    res.json({ success: true, data: { issue } });
  } catch (error) {
    handleIssueError(error, res, next);
  }
}
