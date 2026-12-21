import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "../db/index.js";
import {
  certificates,
  credentialClaims,
  issueActivities,
  issueAttachments,
  issues,
  users,
} from "../db/schema.js";
import {
  detectIssueAttachmentType,
  readIssueAttachment,
  removeIssueAttachment,
  storeIssueAttachment,
  type DetectedIssueAttachmentType,
} from "./issue-attachment-storage.service.js";

export const ISSUE_TYPE_OPTIONS = [
  { value: "INCORRECT_INFORMATION", label: "Incorrect information" },
  { value: "NAME_CHANGE", label: "Name change" },
  { value: "MISSING_CREDENTIAL_DETAIL", label: "Missing credential detail" },
  { value: "CERTIFICATE_NOT_ACCESSIBLE", label: "Certificate not accessible" },
  { value: "OTHER", label: "Other" },
] as const;

export const ISSUE_TYPE_VALUES = ISSUE_TYPE_OPTIONS.map((item) => item.value);
export type IssueType = (typeof ISSUE_TYPE_OPTIONS)[number]["value"];
export type IssueStatus = "NEW" | "UNDER_REVIEW" | "RESOLVED" | "DECLINED";

export const ISSUE_STATUS_TRANSITIONS: Record<IssueStatus, readonly IssueStatus[]> = {
  NEW: ["UNDER_REVIEW", "RESOLVED", "DECLINED"],
  UNDER_REVIEW: ["RESOLVED", "DECLINED"],
  RESOLVED: ["UNDER_REVIEW"],
  DECLINED: ["UNDER_REVIEW"],
};

export function canTransitionIssueStatus(
  current: IssueStatus,
  next: IssueStatus,
): boolean {
  return ISSUE_STATUS_TRANSITIONS[current].includes(next);
}

export class IssueServiceError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "IssueServiceError";
  }
}

const MAX_ISSUE_ATTACHMENT_SIZE = 10 * 1024 * 1024;

interface CreateIssueInput {
  certificateId: string;
  issueType: IssueType;
  description: string;
  file?: {
    buffer: Buffer;
    originalName: string;
  };
}

interface ListIssuerIssuesInput {
  status?: IssueStatus;
  category?: IssueType;
  search?: string;
  page: number;
  pageSize: number;
}

function displayFileName(value: string): string {
  const name = value.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!name) return "attachment";
  return name.slice(0, 255);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

async function findUserId(clerkUserId: string): Promise<number> {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.clerkId, clerkUserId))
    .limit(1);
  if (!user) {
    throw new IssueServiceError("An active CertifyVault profile is required.", 403);
  }
  return user.id;
}

function requireValidAttachment(contents: Buffer): DetectedIssueAttachmentType {
  if (contents.length === 0 || contents.length > MAX_ISSUE_ATTACHMENT_SIZE) {
    throw new IssueServiceError("Attachments must be 10 MB or smaller.", 413);
  }
  const detected = detectIssueAttachmentType(contents);
  if (!detected) {
    throw new IssueServiceError(
      "Upload a PDF or a PNG, JPEG, GIF, or WebP image.",
      400,
    );
  }
  return detected;
}

export function listIssueTypes() {
  return ISSUE_TYPE_OPTIONS;
}

export async function getIssueOwnerId(clerkUserId: string): Promise<number> {
  return findUserId(clerkUserId);
}

export async function listHolderIssueCertificates(clerkUserId: string) {
  const holderId = await findUserId(clerkUserId);
  const rows = await db
    .select({
      certificateId: certificates.certificateId,
      title: certificates.title,
      issueDate: certificates.issueDate,
      status: certificates.status,
      issuerName: users.institutionName,
      issuerFirstName: users.firstName,
      issuerLastName: users.lastName,
    })
    .from(credentialClaims)
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .innerJoin(users, eq(certificates.issuerId, users.id))
    .where(
      and(
        eq(credentialClaims.holderId, holderId),
        eq(credentialClaims.status, "claimed"),
      ),
    )
    .orderBy(desc(credentialClaims.claimedAt));

  return rows.map((row) => ({
    certificateId: row.certificateId,
    title: row.title,
    issuer:
      row.issuerName ??
      `${row.issuerFirstName} ${row.issuerLastName}`.trim(),
    issueDate: row.issueDate,
    status: row.status,
  }));
}

export async function createHolderIssue(
  clerkUserId: string,
  input: CreateIssueInput,
) {
  const holderId = await findUserId(clerkUserId);
  const [certificate] = await db
    .select({
      id: certificates.id,
      issuerId: certificates.issuerId,
    })
    .from(certificates)
    .where(eq(certificates.certificateId, input.certificateId))
    .limit(1);

  if (!certificate) {
    throw new IssueServiceError("Certificate not found.", 404);
  }
  if (!certificate.issuerId) {
    throw new IssueServiceError("This certificate has no issuer to review the issue.", 409);
  }
  const issuerId = certificate.issuerId;

  const [claim] = await db
    .select({ id: credentialClaims.id })
    .from(credentialClaims)
    .where(
      and(
        eq(credentialClaims.certificateRowId, certificate.id),
        eq(credentialClaims.holderId, holderId),
        eq(credentialClaims.status, "claimed"),
      ),
    )
    .limit(1);
  if (!claim) {
    throw new IssueServiceError(
      "You can only raise issues for certificates in your wallet.",
      403,
    );
  }

  let detectedFile: DetectedIssueAttachmentType | undefined;
  let storageKey: string | undefined;
  if (input.file) {
    detectedFile = requireValidAttachment(input.file.buffer);
    storageKey = await storeIssueAttachment(
      input.file.buffer,
      detectedFile.mimeType,
    );
  }

  let issueId: number;
  try {
    issueId = await db.transaction(async (tx) => {
      const [issue] = await tx
        .insert(issues)
        .values({
          certificateRowId: certificate.id,
          holderId,
          issuerId,
          issueType: input.issueType,
          description: input.description,
        })
        .returning({ id: issues.id });
      if (!issue) {
        throw new IssueServiceError("Unable to create the issue.", 500);
      }

      await tx.insert(issueActivities).values({
        issueId: issue.id,
        label: "Issue submitted by holder",
        actorId: holderId,
      });

      if (input.file && detectedFile && storageKey) {
        await tx.insert(issueAttachments).values({
          issueId: issue.id,
          storageKey,
          fileName: displayFileName(input.file.originalName),
          mimeType: detectedFile.mimeType,
          size: input.file.buffer.length,
        });
      }
      return issue.id;
    });

  } catch (error) {
    if (storageKey) {
      try {
        await removeIssueAttachment(storageKey);
      } catch (cleanupError) {
        console.error("Failed to clean up an unlinked issue attachment:", cleanupError);
      }
    }
    throw error;
  }
  return getHolderIssueDetail(issueId, holderId);
}

export async function listHolderIssues(clerkUserId: string) {
  const holderId = await findUserId(clerkUserId);
  const rows = await db
    .select({
      id: issues.id,
      referenceNo: issues.referenceNo,
      issueType: issues.issueType,
      description: issues.description,
      status: issues.status,
      priority: issues.priority,
      createdAt: issues.createdAt,
      certificateId: certificates.certificateId,
      credential: certificates.title,
    })
    .from(issues)
    .innerJoin(certificates, eq(issues.certificateRowId, certificates.id))
    .where(eq(issues.holderId, holderId))
    .orderBy(desc(issues.createdAt), desc(issues.id));

  if (rows.length === 0) return [];
  const notes = await db
    .select({
      issueId: issueActivities.issueId,
      note: issueActivities.note,
    })
    .from(issueActivities)
    .innerJoin(users, eq(issueActivities.actorId, users.id))
    .where(
      and(
        inArray(issueActivities.issueId, rows.map((row) => row.id)),
        eq(users.role, "issuer"),
        isNotNull(issueActivities.note),
      ),
    )
    .orderBy(desc(issueActivities.createdAt), desc(issueActivities.id));
  const latestNotes = new Map<number, string>();
  for (const activity of notes) {
    if (activity.note && !latestNotes.has(activity.issueId)) {
      latestNotes.set(activity.issueId, activity.note);
    }
  }
  return rows.map((row) => ({
    ...row,
    latestIssuerNote: latestNotes.get(row.id) ?? null,
  }));
}

export async function listIssuerIssues(
  clerkUserId: string,
  input: ListIssuerIssuesInput,
) {
  const issuerId = await findUserId(clerkUserId);
  const filters: (SQL | undefined)[] = [eq(issues.issuerId, issuerId)];
  if (input.status) filters.push(eq(issues.status, input.status));
  if (input.category) filters.push(eq(issues.issueType, input.category));
  if (input.search) {
    const pattern = `%${escapeLike(input.search)}%`;
    filters.push(
      or(
        ilike(issues.referenceNo, pattern),
        ilike(certificates.certificateId, pattern),
        ilike(users.email, pattern),
        ilike(
          sql`${users.firstName} || ' ' || ${users.lastName}`,
          pattern,
        ),
      ),
    );
  }

  const [items, [totalRow], statusRows] = await Promise.all([
    db
      .select({
        id: issues.id,
        referenceNo: issues.referenceNo,
        holderName: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
        email: users.email,
        certificateId: certificates.certificateId,
        credential: certificates.title,
        issueType: issues.issueType,
        description: issues.description,
        submittedAt: issues.createdAt,
        status: issues.status,
        priority: issues.priority,
      })
      .from(issues)
      .innerJoin(certificates, eq(issues.certificateRowId, certificates.id))
      .innerJoin(users, eq(issues.holderId, users.id))
      .where(and(...filters))
      .orderBy(desc(issues.createdAt), desc(issues.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize),
    db
      .select({ total: count() })
      .from(issues)
      .innerJoin(certificates, eq(issues.certificateRowId, certificates.id))
      .innerJoin(users, eq(issues.holderId, users.id))
      .where(and(...filters)),
    db
      .select({ status: issues.status, total: count() })
      .from(issues)
      .where(eq(issues.issuerId, issuerId))
      .groupBy(issues.status),
  ]);

  const counts: Record<IssueStatus, number> = {
    NEW: 0,
    UNDER_REVIEW: 0,
    RESOLVED: 0,
    DECLINED: 0,
  };
  for (const row of statusRows) counts[row.status] = row.total;
  const all = Object.values(counts).reduce((sum, value) => sum + value, 0);

  return {
    items,
    total: totalRow?.total ?? 0,
    page: input.page,
    pageSize: input.pageSize,
    counts: { all, ...counts },
  };
}

async function loadIssueDetail(issueId: number) {
  const [issue] = await db
    .select({
      id: issues.id,
      referenceNo: issues.referenceNo,
      holderId: issues.holderId,
      issuerId: issues.issuerId,
      holderName: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
      email: users.email,
      certificateId: certificates.certificateId,
      credential: certificates.title,
      issueType: issues.issueType,
      description: issues.description,
      submittedAt: issues.createdAt,
      status: issues.status,
      priority: issues.priority,
    })
    .from(issues)
    .innerJoin(certificates, eq(issues.certificateRowId, certificates.id))
    .innerJoin(users, eq(issues.holderId, users.id))
    .where(eq(issues.id, issueId))
    .limit(1);

  if (!issue) throw new IssueServiceError("Issue not found.", 404);

  const [attachments, activities] = await Promise.all([
    db
      .select({
        id: issueAttachments.id,
        fileName: issueAttachments.fileName,
        mimeType: issueAttachments.mimeType,
        size: issueAttachments.size,
      })
      .from(issueAttachments)
      .where(eq(issueAttachments.issueId, issueId))
      .orderBy(issueAttachments.id),
    db
      .select({
        id: issueActivities.id,
        label: issueActivities.label,
        note: issueActivities.note,
        actorId: users.id,
        actorName: sql<string>`${users.firstName} || ' ' || ${users.lastName}`,
        actorRole: users.role,
        createdAt: issueActivities.createdAt,
      })
      .from(issueActivities)
      .innerJoin(users, eq(issueActivities.actorId, users.id))
      .where(eq(issueActivities.issueId, issueId))
      .orderBy(issueActivities.createdAt, issueActivities.id),
  ]);

  return {
    ...issue,
    attachments,
    activity: activities,
  };
}

export async function getHolderIssueDetail(issueId: number, holderId: number) {
  const issue = await loadIssueDetail(issueId);
  if (issue.holderId !== holderId) {
    throw new IssueServiceError("You do not have access to this issue.", 403);
  }
  const { holderId: _holderId, issuerId: _issuerId, ...visibleIssue } = issue;
  return visibleIssue;
}

export async function getIssuerIssueDetail(issueId: number, issuerId: number) {
  const issue = await loadIssueDetail(issueId);
  if (issue.issuerId !== issuerId) {
    throw new IssueServiceError("You do not have access to this issue.", 403);
  }
  const { holderId: _holderId, issuerId: _issuerId, ...visibleIssue } = issue;
  return visibleIssue;
}

export async function changeIssuerIssueStatus(
  clerkUserId: string,
  issueId: number,
  status: IssueStatus,
  note?: string,
) {
  const issuerId = await findUserId(clerkUserId);
  await db.transaction(async (tx) => {
    const [issue] = await tx
      .select({
        id: issues.id,
        issuerId: issues.issuerId,
        status: issues.status,
      })
      .from(issues)
      .where(eq(issues.id, issueId))
      .for("update")
      .limit(1);
    if (!issue) throw new IssueServiceError("Issue not found.", 404);
    if (issue.issuerId !== issuerId) {
      throw new IssueServiceError("You do not have access to this issue.", 403);
    }
    if (!canTransitionIssueStatus(issue.status, status)) {
      throw new IssueServiceError(
        `Cannot change an issue from ${issue.status} to ${status}.`,
        409,
      );
    }

    const labels: Record<IssueStatus, string> = {
      NEW: "Issue submitted by holder",
      UNDER_REVIEW: issue.status === "RESOLVED" || issue.status === "DECLINED"
        ? "Issue reopened"
        : "Review started",
      RESOLVED: "Resolved",
      DECLINED: "Declined",
    };

    await tx
      .update(issues)
      .set({ status, updatedAt: new Date() })
      .where(eq(issues.id, issueId));
    await tx.insert(issueActivities).values({
      issueId,
      label: labels[status],
      note: note || null,
      actorId: issuerId,
    });
  });
  return getIssuerIssueDetail(issueId, issuerId);
}

export async function downloadIssueAttachment(
  clerkUserId: string,
  issueId: number,
  attachmentId: number,
) {
  const userId = await findUserId(clerkUserId);
  const [issue] = await db
    .select({ holderId: issues.holderId, issuerId: issues.issuerId })
    .from(issues)
    .where(eq(issues.id, issueId))
    .limit(1);
  if (!issue) throw new IssueServiceError("Issue not found.", 404);
  if (issue.holderId !== userId && issue.issuerId !== userId) {
    throw new IssueServiceError("You do not have access to this issue.", 403);
  }

  const [attachment] = await db
    .select({
      storageKey: issueAttachments.storageKey,
      fileName: issueAttachments.fileName,
      mimeType: issueAttachments.mimeType,
    })
    .from(issueAttachments)
    .where(
      and(
        eq(issueAttachments.id, attachmentId),
        eq(issueAttachments.issueId, issueId),
      ),
    )
    .limit(1);
  if (!attachment) {
    throw new IssueServiceError("Issue attachment not found.", 404);
  }

  const contents = await readIssueAttachment(attachment.storageKey);
  return { ...attachment, contents };
}
