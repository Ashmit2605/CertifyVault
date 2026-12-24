import { randomBytes } from "node:crypto";
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  certificateAuditLogs,
  certificates,
  credentialClaims,
  users,
  verificationReports,
} from "../db/schema.js";

export class VerificationReportError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "VerificationReportError";
  }
}

export type ReportRecipient = "none" | "holder" | "issuer" | "both";
export type IssuerAlertStatus = "open" | "reviewed" | "resolved";
export type VerificationMode = "ocr_document" | "reference_lookup" | "qr_signed";

export interface SaveVerificationReportInput {
  verificationMode: VerificationMode;
  certificateId?: string | null;
  status: string;
  overallOutcome: string;
  authenticityScore?: number | null;
  riskScore?: number | null;
  studentName?: string | null;
  certificateTitle?: string | null;
  institutionName?: string | null;
  verifierNote?: string | null;
  reportJson: Record<string, unknown>;
  sendTo: ReportRecipient;
  isSaved?: boolean;
}

function generateReportRef(): string {
  const year = new Date().getUTCFullYear();
  return `VR-${year}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

/**
 * Strip heavy base64 preview images before storing JSON snapshots in PostgreSQL
 * so saved verification reports remain fast, lightweight, and safe to list.
 */
function sanitizeReportSnapshot(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeReportSnapshot(item, depth + 1));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (
        (k === "diff_map_base64" ||
          k === "ela_heatmap_base64" ||
          k === "preview_base64") &&
        typeof v === "string" &&
        v.length > 0
      ) {
        out[k] = null;
        out[`${k}_omitted`] = true;
      } else {
        out[k] = sanitizeReportSnapshot(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

async function getActiveUserByClerkId(clerkUserId: string) {
  const [user] = await db
    .select({
      id: users.id,
      role: users.role,
      isActive: users.isActive,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      institutionName: users.institutionName,
    })
    .from(users)
    .where(eq(users.clerkId, clerkUserId))
    .limit(1);

  if (!user || !user.isActive) {
    throw new VerificationReportError("An active CertifyVault account is required.", 403);
  }
  return user;
}

function clampOptionalInt(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export async function saveAndShareVerificationReport(
  clerkUserId: string,
  input: SaveVerificationReportInput,
) {
  const verifier = await getActiveUserByClerkId(clerkUserId);

  let certificateRowId: number | null = null;
  let normalizedCertId: string | null = input.certificateId?.trim().toUpperCase() || null;
  let issuerId: number | null = null;
  let holderId: number | null = null;
  let studentName = input.studentName?.trim() || null;
  let certificateTitle = input.certificateTitle?.trim() || null;
  let institutionName = input.institutionName?.trim() || null;

  if (normalizedCertId) {
    const [cert] = await db
      .select({
        id: certificates.id,
        certificateId: certificates.certificateId,
        issuerId: certificates.issuerId,
        studentName: certificates.studentName,
        title: certificates.title,
        institutionName: users.institutionName,
      })
      .from(certificates)
      .leftJoin(users, eq(certificates.issuerId, users.id))
      .where(eq(certificates.certificateId, normalizedCertId))
      .limit(1);

    if (cert) {
      certificateRowId = cert.id;
      normalizedCertId = cert.certificateId;
      issuerId = cert.issuerId;
      studentName = studentName ?? cert.studentName;
      certificateTitle = certificateTitle ?? cert.title;
      institutionName = institutionName ?? cert.institutionName;

      // Locate holder user via credential_claims for this certificate
      const [claim] = await db
        .select({ holderId: credentialClaims.holderId })
        .from(credentialClaims)
        .where(
          and(
            eq(credentialClaims.certificateRowId, cert.id),
            sql`${credentialClaims.holderId} IS NOT NULL`,
          ),
        )
        .orderBy(desc(credentialClaims.updatedAt))
        .limit(1);
      if (claim?.holderId) {
        holderId = claim.holderId;
      }
    }
  }

  const now = new Date();
  const sendToHolder = input.sendTo === "holder" || input.sendTo === "both";
  const sendToIssuer = input.sendTo === "issuer" || input.sendTo === "both";
  const sanitizedSnapshot = sanitizeReportSnapshot(input.reportJson) as Record<string, unknown>;

  const [created] = await db
    .insert(verificationReports)
    .values({
      reportRef: generateReportRef(),
      verifierId: verifier.id,
      certificateRowId,
      certificateId: normalizedCertId,
      issuerId,
      holderId,
      verificationMode: input.verificationMode,
      status: input.status.slice(0, 40),
      overallOutcome: input.overallOutcome.slice(0, 32),
      authenticityScore: clampOptionalInt(input.authenticityScore),
      riskScore: clampOptionalInt(input.riskScore),
      studentName,
      certificateTitle,
      institutionName,
      verifierNote: input.verifierNote?.trim().slice(0, 2000) || null,
      reportJson: sanitizedSnapshot,
      sentTo: input.sendTo,
      sentToHolderAt: sendToHolder ? now : null,
      sentToIssuerAt: sendToIssuer ? now : null,
      issuerStatus: "open",
      isSaved: Boolean(input.isSaved),
      updatedAt: now,
    })
    .returning();

  if (!created) {
    throw new VerificationReportError("Could not save verification report.", 500);
  }

  if (certificateRowId) {
    try {
      await db.insert(certificateAuditLogs).values({
        actorId: verifier.id,
        certificateRowId,
        action:
          input.sendTo === "none"
            ? "verification_report.saved"
            : `verification_report.sent_${input.sendTo}`,
        metadata: {
          reportRef: created.reportRef,
          overallOutcome: created.overallOutcome,
          authenticityScore: created.authenticityScore,
          riskScore: created.riskScore,
        },
      });
    } catch {
      // Non-blocking audit log
    }
  }

  return {
    report: {
      id: created.id,
      reportRef: created.reportRef,
      certificateId: created.certificateId,
      verificationMode: created.verificationMode,
      status: created.status,
      overallOutcome: created.overallOutcome,
      authenticityScore: created.authenticityScore,
      riskScore: created.riskScore,
      studentName: created.studentName,
      certificateTitle: created.certificateTitle,
      institutionName: created.institutionName,
      verifierNote: created.verifierNote,
      sentTo: created.sentTo,
      sentToHolderAt: created.sentToHolderAt,
      sentToIssuerAt: created.sentToIssuerAt,
      issuerStatus: created.issuerStatus,
      isSaved: created.isSaved,
      createdAt: created.createdAt,
    },
    delivery: {
      issuerLinked: Boolean(issuerId),
      holderLinked: Boolean(holderId),
    },
  };
}

function classifyUiStatus(overallOutcome: string, status: string): "verified" | "review" | "failed" {
  const o = overallOutcome.toUpperCase();
  const s = status.toLowerCase();
  if (o === "VERIFIED_AUTHENTIC" || s === "issued" || s === "verified_match") {
    return "verified";
  }
  if (
    o === "VERIFIED_TAMPERED" ||
    s === "mismatch" ||
    s === "revoked" ||
    s === "integrity_mismatch" ||
    s === "qr_invalid" ||
    s === "expired" ||
    s === "processing_failed"
  ) {
    return "failed";
  }
  return "review";
}

function toSummaryRow(row: typeof verificationReports.$inferSelect) {
  return {
    id: row.id,
    reportRef: row.reportRef,
    certificateId: row.certificateId,
    verificationMode: row.verificationMode,
    status: row.status,
    uiStatus: classifyUiStatus(row.overallOutcome, row.status),
    overallOutcome: row.overallOutcome,
    authenticityScore: row.authenticityScore,
    riskScore: row.riskScore,
    studentName: row.studentName,
    certificateTitle: row.certificateTitle,
    institutionName: row.institutionName,
    verifierNote: row.verifierNote,
    sentTo: row.sentTo,
    sentToHolderAt: row.sentToHolderAt,
    sentToIssuerAt: row.sentToIssuerAt,
    issuerStatus: row.issuerStatus,
    isSaved: row.isSaved,
    createdAt: row.createdAt,
  };
}

export async function listVerifierReports(
  clerkUserId: string,
  options: {
    search?: string;
    status?: string;
    savedOnly?: boolean;
    page?: unknown;
    pageSize?: unknown;
  },
) {
  const verifier = await getActiveUserByClerkId(clerkUserId);
  const page = Math.max(1, Math.min(10000, Number(options.page) || 1));
  const pageSize = Math.max(1, Math.min(100, Number(options.pageSize) || 50));

  const filters = [eq(verificationReports.verifierId, verifier.id)];
  if (options.savedOnly) {
    filters.push(eq(verificationReports.isSaved, true));
  }
  if (options.status && options.status !== "all") {
    const bucket = options.status.toLowerCase();
    if (bucket === "verified") {
      filters.push(eq(verificationReports.overallOutcome, "VERIFIED_AUTHENTIC"));
    } else if (bucket === "failed") {
      filters.push(
        inArray(verificationReports.overallOutcome, ["VERIFIED_TAMPERED"]),
      );
    } else if (bucket === "review") {
      filters.push(
        inArray(verificationReports.overallOutcome, [
          "SUSPICIOUS",
          "INCONCLUSIVE",
          "UNVERIFIED",
        ]),
      );
    }
  }
  if (options.search?.trim()) {
    const q = `%${options.search.trim().replace(/[%_]/g, "\\$&")}%`;
    filters.push(
      or(
        ilike(verificationReports.reportRef, q),
        ilike(verificationReports.certificateId, q),
        ilike(verificationReports.studentName, q),
        ilike(verificationReports.certificateTitle, q),
        ilike(verificationReports.institutionName, q),
      )!,
    );
  }

  const where = and(...filters);
  const [rows, [countRow]] = await Promise.all([
    db
      .select()
      .from(verificationReports)
      .where(where)
      .orderBy(desc(verificationReports.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(verificationReports)
      .where(where),
  ]);

  return {
    reports: rows.map(toSummaryRow),
    pagination: {
      page,
      pageSize,
      total: countRow?.total ?? 0,
    },
  };
}

export async function getVerifierDashboardData(clerkUserId: string) {
  const verifier = await getActiveUserByClerkId(clerkUserId);
  const rows = await db
    .select()
    .from(verificationReports)
    .where(eq(verificationReports.verifierId, verifier.id))
    .orderBy(desc(verificationReports.createdAt))
    .limit(500);

  let verified = 0;
  let review = 0;
  let failed = 0;
  for (const row of rows) {
    const bucket = classifyUiStatus(row.overallOutcome, row.status);
    if (bucket === "verified") verified += 1;
    else if (bucket === "failed") failed += 1;
    else review += 1;
  }

  // Build last 7 days activity buckets
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const now = new Date();
  const buckets: Array<{ key: string; day: string; count: number }> = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    buckets.push({ key, day: dayNames[d.getUTCDay()] ?? "", count: 0 });
  }
  const bucketMap = new Map(buckets.map((b) => [b.key, b]));
  for (const row of rows) {
    const key = new Date(row.createdAt).toISOString().slice(0, 10);
    const target = bucketMap.get(key);
    if (target) target.count += 1;
  }

  return {
    stats: {
      total: rows.length,
      verified,
      review,
      failed,
    },
    activity: buckets.map(({ day, count }) => ({ day, count })),
    recent: rows.slice(0, 10).map(toSummaryRow),
  };
}

export async function toggleSavedVerificationReport(
  clerkUserId: string,
  reportId: number,
  isSaved: boolean,
) {
  const verifier = await getActiveUserByClerkId(clerkUserId);
  const [updated] = await db
    .update(verificationReports)
    .set({ isSaved, updatedAt: new Date() })
    .where(
      and(
        eq(verificationReports.id, reportId),
        eq(verificationReports.verifierId, verifier.id),
      ),
    )
    .returning();

  if (!updated) {
    throw new VerificationReportError("Verification report not found.", 404);
  }
  return toSummaryRow(updated);
}

export async function getVerificationReportDetail(
  clerkUserId: string,
  reportId: number,
) {
  const user = await getActiveUserByClerkId(clerkUserId);
  const [row] = await db
    .select({
      report: verificationReports,
      verifierFirstName: users.firstName,
      verifierLastName: users.lastName,
      verifierEmail: users.email,
    })
    .from(verificationReports)
    .innerJoin(users, eq(verificationReports.verifierId, users.id))
    .where(eq(verificationReports.id, reportId))
    .limit(1);

  if (!row) {
    throw new VerificationReportError("Verification report not found.", 404);
  }

  const r = row.report;
  const isOwner = r.verifierId === user.id;
  const isIssuerRecipient =
    r.issuerId === user.id && (r.sentTo === "issuer" || r.sentTo === "both");
  const isHolderRecipient =
    r.holderId === user.id && (r.sentTo === "holder" || r.sentTo === "both");
  const isAdmin = user.role === "admin";

  if (!isOwner && !isIssuerRecipient && !isHolderRecipient && !isAdmin) {
    throw new VerificationReportError("You do not have permission to view this report.", 403);
  }

  return {
    ...toSummaryRow(r),
    verifierName: `${row.verifierFirstName} ${row.verifierLastName}`.trim(),
    verifierEmail: row.verifierEmail,
    reportJson: r.reportJson,
  };
}

export async function listIssuerVerificationAlerts(clerkUserId: string) {
  const issuer = await getActiveUserByClerkId(clerkUserId);
  if (issuer.role !== "issuer") {
    throw new VerificationReportError("An active issuer account is required.", 403);
  }

  const rows = await db
    .select({
      report: verificationReports,
      verifierFirstName: users.firstName,
      verifierLastName: users.lastName,
      verifierEmail: users.email,
    })
    .from(verificationReports)
    .innerJoin(users, eq(verificationReports.verifierId, users.id))
    .where(
      and(
        eq(verificationReports.issuerId, issuer.id),
        inArray(verificationReports.sentTo, ["issuer", "both"]),
      ),
    )
    .orderBy(desc(verificationReports.sentToIssuerAt), desc(verificationReports.createdAt))
    .limit(200);

  return rows.map((row) => ({
    ...toSummaryRow(row.report),
    verifierName: `${row.verifierFirstName} ${row.verifierLastName}`.trim(),
    verifierEmail: row.verifierEmail,
  }));
}

export async function updateIssuerVerificationAlertStatus(
  clerkUserId: string,
  reportId: number,
  issuerStatus: IssuerAlertStatus,
) {
  const issuer = await getActiveUserByClerkId(clerkUserId);
  if (issuer.role !== "issuer") {
    throw new VerificationReportError("An active issuer account is required.", 403);
  }

  const [updated] = await db
    .update(verificationReports)
    .set({ issuerStatus, updatedAt: new Date() })
    .where(
      and(
        eq(verificationReports.id, reportId),
        eq(verificationReports.issuerId, issuer.id),
        inArray(verificationReports.sentTo, ["issuer", "both"]),
      ),
    )
    .returning();

  if (!updated) {
    throw new VerificationReportError("Verifier alert report not found.", 404);
  }
  return toSummaryRow(updated);
}

export async function listHolderVerificationReports(clerkUserId: string) {
  const holder = await getActiveUserByClerkId(clerkUserId);
  if (holder.role !== "holder") {
    throw new VerificationReportError("An active holder account is required.", 403);
  }

  const rows = await db
    .select({
      report: verificationReports,
      verifierFirstName: users.firstName,
      verifierLastName: users.lastName,
      verifierEmail: users.email,
    })
    .from(verificationReports)
    .innerJoin(users, eq(verificationReports.verifierId, users.id))
    .where(
      and(
        eq(verificationReports.holderId, holder.id),
        inArray(verificationReports.sentTo, ["holder", "both"]),
      ),
    )
    .orderBy(desc(verificationReports.sentToHolderAt), desc(verificationReports.createdAt))
    .limit(200);

  return rows.map((row) => ({
    ...toSummaryRow(row.report),
    verifierName: `${row.verifierFirstName} ${row.verifierLastName}`.trim(),
    verifierEmail: row.verifierEmail,
  }));
}

