import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  ilike,
  isNull,
  isNotNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import { db } from "../db/index.js";
import {
  issueCertificate,
  type CertificateIssueInput,
} from "./certificate.service.js";
import { verifySignedW3cCredential } from "./w3c-credential.service.js";
import {
  bulkImportDocuments,
  bulkImportJobs,
  certificateAuditLogs,
  certificates,
  credentialClaimTokens,
  credentialClaims,
  credentialShareLinks,
  credentialSharingSettings,
  holderEmailOtps,
  invitationOutbox,
  recipientRecords,
  structuredCredentials,
  users,
} from "../db/schema.js";

export class CredentialLifecycleError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "CredentialLifecycleError";
  }
}

export async function listActiveIssuerInstitutions() {
  const records = await db
    .selectDistinct({ institutionName: users.institutionName })
    .from(users)
    .where(
      and(
        eq(users.role, "issuer"),
        eq(users.isActive, true),
        isNotNull(users.institutionName),
      ),
    );
  return records
    .map((record) => record.institutionName?.trim())
    .filter((name): name is string => Boolean(name))
    .sort((left, right) => left.localeCompare(right));
}

function workerErrorDetails(error: unknown) {
  if (error instanceof Error) {
    const details: {
      errorName: string;
      errorMessage: string;
      errorCode?: string;
      causeName?: string;
    } = {
      errorName: error.name,
      errorMessage: error.message,
    };
    let cause: unknown = error;
    for (let depth = 0; depth < 5; depth += 1) {
      if (
        typeof cause !== "object" ||
        cause === null ||
        !("cause" in cause)
      ) {
        break;
      }
      cause = cause.cause;
      if (cause instanceof Error) {
        details.errorMessage = cause.message;
        details.causeName = cause.name;
      }
      if (
        typeof cause === "object" &&
        cause !== null &&
        "code" in cause &&
        typeof cause.code === "string"
      ) {
        details.errorCode = cause.code;
      }
    }
    return details;
  }
  return {
    errorName: "UnknownError",
    errorMessage: String(error),
  };
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function normalizeClaimCode(code: string) {
  return code.replace(/[\s-]/g, "").toLowerCase();
}

function createClaimCode() {
  const rawCode = randomBytes(10).toString("hex").toUpperCase();
  return rawCode.match(/.{1,5}/g)?.join("-") ?? rawCode;
}

function claimEmailOtpHmac(value: string) {
  const secret = process.env.CLAIM_OTP_SECRET?.trim();
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error(
      "CLAIM_OTP_SECRET must be configured with at least 32 bytes.",
    );
  }
  return createHmac("sha256", secret).update(value, "utf8").digest("hex");
}

function normalizeClaimEmail(email: string) {
  return email.trim().toLowerCase();
}

function hashClaimEmailOtp(otp: string, email: string) {
  return claimEmailOtpHmac(`otp\0${normalizeClaimEmail(email)}\0${otp}`);
}

function hashClaimEmail(email: string) {
  return claimEmailOtpHmac(`email\0${normalizeClaimEmail(email)}`);
}

function matchesClaimEmailOtp(otp: string, email: string, expectedHash: string) {
  const actual = Buffer.from(hashClaimEmailOtp(otp, email), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function maskHolderEmail(email: string) {
  const atIndex = email.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === email.length - 1) return "***";

  const localPart = email.slice(0, atIndex);
  const visibleLocalPart = localPart.slice(0, 2);
  const maskedLocalPart =
    visibleLocalPart +
    "*".repeat(
      Math.max(3, localPart.length - visibleLocalPart.length),
    );
  return `${maskedLocalPart}@${email.slice(atIndex + 1)}`;
}

type AccountQueryExecutor = Pick<typeof db, "select">;

async function getAccount(
  clerkUserId: string,
  role: "issuer" | "holder",
  executor: AccountQueryExecutor = db,
) {
  const [user] = await executor
    .select()
    .from(users)
    .where(eq(users.clerkId, clerkUserId))
    .limit(1);
  if (!user || user.role !== role || !user.isActive) {
    throw new CredentialLifecycleError(`An active ${role} account is required.`, 403);
  }
  return user;
}

export async function createRecipientRecord(
  clerkUserId: string,
  input: {
    recipientName: string;
    institutionReference: string | null;
    email: string | null;
    academicDetails: Record<string, string | number | null> | null;
  },
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  const [created] = await db
    .insert(recipientRecords)
    .values({
      issuerId: issuer.id,
      recipientName: input.recipientName,
      institutionReference: input.institutionReference,
      email: input.email?.toLowerCase() ?? null,
      academicDetails: input.academicDetails,
    })
    .returning();
  if (!created) throw new CredentialLifecycleError("Recipient could not be created.", 500);
  await db.insert(certificateAuditLogs).values({
    actorId: issuer.id,
    action: "recipient.created",
    metadata: { recipientId: created.id },
  });
  return created;
}

export async function listRecipientRecords(
  clerkUserId: string,
  search?: string,
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  return db
    .select()
    .from(recipientRecords)
    .where(
      and(
        eq(recipientRecords.issuerId, issuer.id),
        search?.trim()
          ? or(
              ilike(recipientRecords.recipientName, `%${search.trim()}%`),
              ilike(recipientRecords.institutionReference, `%${search.trim()}%`),
            )
          : undefined,
      ),
    )
    .orderBy(desc(recipientRecords.createdAt));
}

export async function listRecipientCertificates(
  clerkUserId: string,
  recipientId: number,
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  const [recipient] = await db
    .select({ id: recipientRecords.id })
    .from(recipientRecords)
    .where(
      and(
        eq(recipientRecords.id, recipientId),
        eq(recipientRecords.issuerId, issuer.id),
      ),
    )
    .limit(1);
  if (!recipient) throw new CredentialLifecycleError("Recipient not found.", 404);
  return db
    .select({
      id: certificates.id,
      certificateId: certificates.certificateId,
      certificateNumber: certificates.certificateNumber,
      title: certificates.title,
      certificateType: certificates.certificateType,
      course: certificates.course,
      issueDate: certificates.issueDate,
      status: certificates.status,
      issuedAt: certificates.issuedAt,
    })
    .from(certificates)
    .where(
      and(
        eq(certificates.recipientId, recipientId),
        eq(certificates.issuerId, issuer.id),
      ),
    )
    .orderBy(desc(certificates.issuedAt));
}

export async function listIssuerRecipientCertificateGroups(
  clerkUserId: string,
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  const certificateFields = {
    id: certificates.id,
    certificateId: certificates.certificateId,
    certificateNumber: certificates.certificateNumber,
    studentName: certificates.studentName,
    title: certificates.title,
    course: certificates.course,
    status: certificates.status,
    issuedAt: certificates.issuedAt,
    recipientId: recipientRecords.id,
    recipientName: recipientRecords.recipientName,
    email: recipientRecords.email,
    emailVerifiedAt: recipientRecords.emailVerifiedAt,
    institutionReference: recipientRecords.institutionReference,
  };
  const individualCertificates = await db
    .select(certificateFields)
    .from(certificates)
    .leftJoin(recipientRecords, eq(certificates.recipientId, recipientRecords.id))
    .where(
      and(
        eq(certificates.issuerId, issuer.id),
        isNull(certificates.bulkImportDocumentId),
      ),
    )
    .orderBy(desc(certificates.issuedAt));
  const bulkCertificates = await db
    .select({
      ...certificateFields,
      jobId: bulkImportJobs.id,
      jobCreatedAt: bulkImportJobs.createdAt,
      jobStatus: bulkImportJobs.status,
    })
    .from(certificates)
    .innerJoin(
      bulkImportDocuments,
      eq(certificates.bulkImportDocumentId, bulkImportDocuments.id),
    )
    .innerJoin(bulkImportJobs, eq(bulkImportDocuments.jobId, bulkImportJobs.id))
    .leftJoin(recipientRecords, eq(certificates.recipientId, recipientRecords.id))
    .where(eq(certificates.issuerId, issuer.id))
    .orderBy(desc(bulkImportJobs.createdAt), bulkImportDocuments.rowNumber);

  return { individualCertificates, bulkCertificates };
}

export async function attestAndInviteBulkImport(
  clerkUserId: string,
  jobId: number,
  evidence: string,
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  const [job] = await db
    .select({ id: bulkImportJobs.id })
    .from(bulkImportJobs)
    .where(
      and(
        eq(bulkImportJobs.id, jobId),
        eq(bulkImportJobs.issuerId, issuer.id),
      ),
    )
    .limit(1);
  if (!job) throw new CredentialLifecycleError("Bulk import not found.", 404);

  const rows = await db
    .select({
      certificateRowId: certificates.id,
      certificateId: certificates.certificateId,
      certificateStatus: certificates.status,
      recipientId: recipientRecords.id,
      email: recipientRecords.email,
      emailVerifiedAt: recipientRecords.emailVerifiedAt,
    })
    .from(certificates)
    .innerJoin(
      bulkImportDocuments,
      eq(certificates.bulkImportDocumentId, bulkImportDocuments.id),
    )
    .leftJoin(recipientRecords, eq(certificates.recipientId, recipientRecords.id))
    .where(
      and(
        eq(certificates.issuerId, issuer.id),
        eq(bulkImportDocuments.jobId, jobId),
      ),
    );
  const eligible = rows.filter(
    (row) =>
      row.certificateStatus === "issued" &&
      row.recipientId !== null &&
      row.email !== null,
  );
  if (eligible.length === 0) {
    throw new CredentialLifecycleError(
      "This import has no issued certificates with recipient email addresses to process.",
      409,
    );
  }

  return db.transaction(async (transaction) => {
    const recipientIds = [...new Set(
      eligible.flatMap((row) =>
        row.recipientId !== null && row.emailVerifiedAt === null
          ? [row.recipientId]
          : [],
      ),
    )];
    const now = new Date();
    if (recipientIds.length > 0) {
      await transaction
        .update(recipientRecords)
        .set({ emailVerifiedAt: now, updatedAt: now })
        .where(
          and(
            eq(recipientRecords.issuerId, issuer.id),
            inArray(recipientRecords.id, recipientIds),
          ),
        );
      await transaction.insert(certificateAuditLogs).values(
        recipientIds.map((recipientId) => ({
          actorId: issuer.id,
          action: "recipient.contact_verified",
          metadata: {
            recipientId,
            evidence: evidence.trim(),
            bulkImportJobId: jobId,
          },
        })),
      );
    }

    let queuedInvitations = 0;
    let alreadyClaimed = 0;
    let invitationAlreadyHandled = 0;
    for (const row of eligible) {
      if (row.recipientId === null || row.email === null) continue;
      let [claim] = await transaction
        .select()
        .from(credentialClaims)
        .where(eq(credentialClaims.certificateRowId, row.certificateRowId))
        .for("update");
      if (claim?.status === "claimed") {
        alreadyClaimed += 1;
        continue;
      }
      if (!claim) {
        [claim] = await transaction
          .insert(credentialClaims)
          .values({
            certificateRowId: row.certificateRowId,
            recipientId: row.recipientId,
            status: "requested",
            claimMethod: "issuer_invitation",
          })
          .onConflictDoNothing()
          .returning();
        if (!claim) {
          [claim] = await transaction
            .select()
            .from(credentialClaims)
            .where(eq(credentialClaims.certificateRowId, row.certificateRowId))
            .for("update");
        }
      }
      if (!claim) {
        throw new CredentialLifecycleError(
          "A claim request could not be created for this import.",
          500,
        );
      }
      if (claim.status === "rejected") {
        await transaction
          .update(credentialClaims)
          .set({
            status: "requested",
            holderId: null,
            claimedAt: null,
            reviewedBy: null,
            reviewedAt: null,
            decisionReason: null,
            claimMethod: "issuer_invitation",
            updatedAt: now,
          })
          .where(eq(credentialClaims.id, claim.id));
      }
      const [existingDelivery] = await transaction
        .select({ id: invitationOutbox.id })
        .from(invitationOutbox)
        .where(
          and(
            eq(invitationOutbox.claimId, claim.id),
            or(
              eq(invitationOutbox.status, "queued"),
              eq(invitationOutbox.status, "sending"),
              eq(invitationOutbox.status, "retry"),
              eq(invitationOutbox.status, "sent"),
            ),
          ),
        )
        .limit(1);
      if (existingDelivery) {
        invitationAlreadyHandled += 1;
        continue;
      }
      await transaction
        .update(credentialClaimTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(credentialClaimTokens.claimId, claim.id),
            isNull(credentialClaimTokens.usedAt),
            isNull(credentialClaimTokens.revokedAt),
          ),
        );
      const [delivery] = await transaction
        .insert(invitationOutbox)
        .values({
          claimId: claim.id,
          recipientEmail: row.email.toLowerCase(),
          status: "queued",
          nextAttemptAt: now,
        })
        .returning({ id: invitationOutbox.id });
      if (!delivery) {
        throw new CredentialLifecycleError(
          "A claim invitation could not be queued for this import.",
          500,
        );
      }
      await transaction.insert(certificateAuditLogs).values({
        actorId: issuer.id,
        certificateRowId: row.certificateRowId,
        action: "claim.invitation_queued",
        metadata: { outboxId: delivery.id, bulkImportJobId: jobId },
      });
      queuedInvitations += 1;
    }

    return {
      attestedRecipients: recipientIds.length,
      queuedInvitations,
      alreadyClaimed,
      invitationAlreadyHandled,
      skippedWithoutEmail: rows.filter((row) => !row.email).length,
      skippedNotIssued: rows.filter((row) => row.certificateStatus !== "issued").length,
    };
  });
}

export async function verifyRecipientContact(
  clerkUserId: string,
  recipientId: number,
  evidence: string,
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  const [existing] = await db
    .select({ email: recipientRecords.email })
    .from(recipientRecords)
    .where(
      and(
        eq(recipientRecords.id, recipientId),
        eq(recipientRecords.issuerId, issuer.id),
      ),
    )
    .limit(1);
  if (!existing?.email) {
    throw new CredentialLifecycleError("Recipient contact not found.", 404);
  }
  const [recipient] = await db
    .update(recipientRecords)
    .set({ emailVerifiedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(recipientRecords.id, recipientId),
        eq(recipientRecords.issuerId, issuer.id),
      ),
    )
    .returning();
  if (!recipient) throw new CredentialLifecycleError("Recipient contact not found.", 404);
  await db.insert(certificateAuditLogs).values({
    actorId: issuer.id,
    action: "recipient.contact_verified",
    metadata: {
      recipientId,
      evidence: evidence.trim(),
    },
  });
  return recipient;
}

export async function createClaimInvitation(
  clerkUserId: string,
  certificateId: string,
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  const [certificate] = await db
    .select({
      id: certificates.id,
      status: certificates.status,
      recipientId: certificates.recipientId,
    })
    .from(certificates)
    .where(
      and(
        eq(certificates.certificateId, certificateId),
        eq(certificates.issuerId, issuer.id),
      ),
    )
    .limit(1);
  if (!certificate) {
    throw new CredentialLifecycleError("Credential not found.", 404);
  }
  if (certificate.status !== "issued") {
    throw new CredentialLifecycleError(
      "A claim invitation can be sent only after issuance is confirmed.",
      409,
    );
  }
  if (!certificate.recipientId) {
    throw new CredentialLifecycleError(
      "Attach an approved recipient record before sending a claim invitation.",
      409,
    );
  }
  const [recipient] = await db
    .select()
    .from(recipientRecords)
    .where(
      and(
        eq(recipientRecords.id, certificate.recipientId),
        eq(recipientRecords.issuerId, issuer.id),
      ),
    )
    .limit(1);
  if (!recipient?.email || !recipient.emailVerifiedAt) {
    throw new CredentialLifecycleError(
      "The recipient must have an institution-verified email address before invitation.",
      409,
    );
  }
  const invitationEmail = recipient.email;

  const result = await db.transaction(async (transaction) => {
    let [claim] = await transaction
      .select()
      .from(credentialClaims)
      .where(eq(credentialClaims.certificateRowId, certificate.id))
      .for("update");
    if (claim?.status === "claimed") {
      throw new CredentialLifecycleError("Credential has already been claimed.", 409);
    }
    if (!claim) {
      [claim] = await transaction
        .insert(credentialClaims)
        .values({
          certificateRowId: certificate.id,
          recipientId: recipient.id,
          status: "requested",
          claimMethod: "issuer_invitation",
        })
        .onConflictDoNothing()
        .returning();
      if (!claim) {
        [claim] = await transaction
          .select()
          .from(credentialClaims)
          .where(eq(credentialClaims.certificateRowId, certificate.id))
          .for("update");
      }
    }
    if (!claim) {
      throw new CredentialLifecycleError("Claim request could not be created.", 500);
    }
    if (claim.status === "rejected") {
      await transaction
        .update(credentialClaims)
        .set({
          status: "requested",
          holderId: null,
          claimedAt: null,
          reviewedBy: null,
          reviewedAt: null,
          decisionReason: null,
          claimMethod: "issuer_invitation",
          updatedAt: new Date(),
        })
        .where(eq(credentialClaims.id, claim.id));
    }
    const [activeDelivery] = await transaction
      .select({ id: invitationOutbox.id })
      .from(invitationOutbox)
      .where(
        and(
          eq(invitationOutbox.claimId, claim.id),
          or(
            eq(invitationOutbox.status, "queued"),
            eq(invitationOutbox.status, "sending"),
            eq(invitationOutbox.status, "retry"),
          ),
        ),
      )
      .limit(1);
    if (activeDelivery) {
      return { claimId: claim.id, deliveryStatus: "queued" as const };
    }
    await transaction
      .update(credentialClaimTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(credentialClaimTokens.claimId, claim.id),
          isNull(credentialClaimTokens.usedAt),
          isNull(credentialClaimTokens.revokedAt),
        ),
      );
    const queuedRows = await transaction
      .insert(invitationOutbox)
      .values([{
        claimId: claim.id,
        recipientEmail: invitationEmail,
        status: "queued",
        nextAttemptAt: new Date(),
      }])
      .returning({ id: invitationOutbox.id });
    const queued = queuedRows[0];
    if (!queued) {
      throw new CredentialLifecycleError("Invitation could not be queued.", 500);
    }
    await transaction.insert(certificateAuditLogs).values({
      actorId: issuer.id,
      certificateRowId: certificate.id,
      action: "claim.invitation_queued",
      metadata: { outboxId: queued.id },
    });
    return { claimId: claim.id, deliveryStatus: "queued" as const };
  });
  return result;
}

export async function listIssuerClaimRequests(clerkUserId: string) {
  const issuer = await getAccount(clerkUserId, "issuer");
  return db
    .select({
      id: credentialClaims.id,
      certificateId: certificates.certificateId,
      studentName: certificates.studentName,
      title: certificates.title,
      status: credentialClaims.status,
      claimMethod: credentialClaims.claimMethod,
      evidenceCategory: credentialClaims.evidenceCategory,
      decisionReason: credentialClaims.decisionReason,
      createdAt: credentialClaims.createdAt,
    })
    .from(credentialClaims)
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .where(
      and(
        eq(certificates.issuerId, issuer.id),
        or(
          eq(credentialClaims.status, "requested"),
          eq(credentialClaims.status, "approved"),
          eq(credentialClaims.status, "rejected"),
        ),
      ),
    )
    .orderBy(desc(credentialClaims.createdAt))
    .limit(100);
}

export async function decideClaimRequest(
  clerkUserId: string,
  claimId: number,
  decision: "approve" | "reject",
  reason: string,
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  return db.transaction(async (transaction) => {
    const [claim] = await transaction
      .select({
        claim: credentialClaims,
        certificateId: certificates.id,
        publicId: certificates.certificateId,
      })
      .from(credentialClaims)
      .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
      .where(
        and(
          eq(credentialClaims.id, claimId),
          eq(certificates.issuerId, issuer.id),
        ),
      )
      .for("update");
    if (!claim) {
      throw new CredentialLifecycleError("Claim request not found.", 404);
    }
    if (
      claim.claim.status !== "requested" ||
      !claim.claim.holderId
    ) {
      throw new CredentialLifecycleError(
        "Only institution-based requests awaiting review can be decided.",
        409,
      );
    }
    const status = decision === "approve" ? "claimed" : "rejected";
    await transaction
      .update(credentialClaims)
      .set({
        status,
        decisionReason: reason,
        reviewedBy: issuer.id,
        reviewedAt: new Date(),
        claimedAt: decision === "approve" ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(credentialClaims.id, claimId));
    if (decision === "approve") {
      await transaction
        .insert(credentialSharingSettings)
        .values({ claimId })
        .onConflictDoNothing();
    }
    const auditAction =
      decision === "approve" ? "claim.approved" : "claim.rejected";
    await transaction.insert(certificateAuditLogs).values({
      actorId: issuer.id,
      certificateRowId: claim.certificateId,
      action: auditAction,
      metadata: { claimId, reason },
    });
    return { claimId, status, certificateId: claim.publicId };
  });
}

async function getHolder(
  clerkUserId: string,
  executor: AccountQueryExecutor = db,
) {
  const holder = await getAccount(clerkUserId, "holder", executor);
  return holder;
}

export async function sendClaimEmailOtp(
  clerkUserId: string,
  email?: string,
  claimId?: number,
  invitationToken?: string,
) {
  const holder = await getHolder(clerkUserId);
  let normalizedEmail = normalizeClaimEmail(email ?? holder.email);
  if (claimId) {
    if (!invitationToken) {
      throw new CredentialLifecycleError("The invitation token is required.", 400);
    }
    const [invitation] = await db
      .select({ recipientEmail: credentialClaimTokens.recipientEmail })
      .from(credentialClaimTokens)
      .innerJoin(credentialClaims, eq(credentialClaimTokens.claimId, credentialClaims.id))
      .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
      .where(
        and(
          eq(credentialClaimTokens.claimId, claimId),
          eq(credentialClaimTokens.tokenHash, hashToken(invitationToken)),
          gt(credentialClaimTokens.expiresAt, new Date()),
          isNull(credentialClaimTokens.usedAt),
          isNull(credentialClaimTokens.revokedAt),
          eq(credentialClaims.status, "requested"),
          eq(certificates.status, "issued"),
          isNull(certificates.revokedAt),
        ),
      )
      .limit(1);
    if (!invitation) {
      throw new CredentialLifecycleError("Invitation is invalid or expired.", 400);
    }
    normalizedEmail = normalizeClaimEmail(invitation.recipientEmail);
  } else {
    const eligible = await db
      .select({ certificateId: certificates.certificateId })
      .from(certificates)
      .innerJoin(recipientRecords, eq(certificates.recipientId, recipientRecords.id))
      .leftJoin(credentialClaims, eq(credentialClaims.certificateRowId, certificates.id))
      .where(
        and(
          eq(certificates.status, "issued"),
          sql`lower(trim(${recipientRecords.email})) = ${normalizedEmail}`,
          or(
            isNull(credentialClaims.id),
            and(
              eq(credentialClaims.status, "requested"),
              eq(credentialClaims.claimMethod, "issuer_invitation"),
              isNull(credentialClaims.holderId),
            ),
          ),
        ),
      )
      .limit(1);
    if (!eligible[0]) {
      throw new CredentialLifecycleError(
        "No eligible certificate was found for this email address.",
        404,
      );
    }
  }
  const isAccountEmail =
    normalizedEmail === normalizeClaimEmail(holder.email);
  const now = new Date();
  const otp = randomInt(0, 1_000_000).toString().padStart(6, "0");
  const otpRecord = await db.transaction(async (transaction) => {
    const [lockedHolder] = await transaction
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, holder.id))
      .for("update");
    if (!lockedHolder) {
      throw new CredentialLifecycleError("Holder account was not found.", 403);
    }

    const hourAgo = new Date(now.getTime() - 60 * 60_000);
    const [recentRequests] = await transaction
      .select({ count: sql<number>`count(*)::int` })
      .from(holderEmailOtps)
      .where(
        and(
          eq(holderEmailOtps.userId, holder.id),
          gt(holderEmailOtps.createdAt, hourAgo),
        ),
      );
    if ((recentRequests?.count ?? 0) >= 5) {
      throw new CredentialLifecycleError(
        "Too many verification code requests. Please try again later.",
        429,
      );
    }

    const cooldownCutoff = new Date(now.getTime() - 60_000);
    const [latestRequest] = await transaction
      .select({ createdAt: holderEmailOtps.createdAt })
      .from(holderEmailOtps)
      .where(eq(holderEmailOtps.userId, holder.id))
      .orderBy(desc(holderEmailOtps.createdAt))
      .limit(1);
    if (
      latestRequest &&
      latestRequest.createdAt.getTime() > cooldownCutoff.getTime()
    ) {
      throw new CredentialLifecycleError(
        "Please wait before requesting another verification code.",
        429,
      );
    }

    await transaction
      .update(holderEmailOtps)
      .set({ expiresAt: now, proofExpiresAt: now })
      .where(
        and(
          eq(holderEmailOtps.userId, holder.id),
          isNull(holderEmailOtps.consumedAt),
          gt(holderEmailOtps.expiresAt, now),
        ),
      );
    const [created] = await transaction
      .insert(holderEmailOtps)
      .values({
        userId: holder.id,
        otpHash: hashClaimEmailOtp(otp, normalizedEmail),
        expiresAt: new Date(now.getTime() + 5 * 60_000),
      })
      .returning({ id: holderEmailOtps.id });
    if (!created) {
      throw new CredentialLifecycleError(
        "Verification code could not be created.",
        500,
      );
    }
    return created;
  });

  const endpoint = process.env.EMAIL_API_URL?.trim();
  const apiKey = process.env.EMAIL_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  try {
    if (!endpoint || !apiKey || !from) {
      throw new Error("Email delivery is not configured.");
    }
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [normalizedEmail],
        subject: "Your CertifyVault email verification code",
        text: `Your CertifyVault verification code is ${otp}. It expires in 5 minutes.`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
  const errorBody = await response.text();

  throw new Error(
    `Email delivery provider returned HTTP ${response.status}: ${errorBody}`,
  );
  }
  } catch (error) {
    await db
      .update(holderEmailOtps)
      .set({ expiresAt: new Date(), proofExpiresAt: new Date() })
      .where(
        and(
          eq(holderEmailOtps.id, otpRecord.id),
          isNull(holderEmailOtps.consumedAt),
        ),
      );
    throw error;
  }

  return {
    message: isAccountEmail
      ? "Verification code sent to your registered email."
      : "Verification code sent to the entered email.",
    maskedEmail: maskHolderEmail(normalizedEmail),
  };
}

export async function verifyClaimEmailOtp(
  clerkUserId: string,
  otp: string,
  email?: string,
  claimId?: number,
  invitationToken?: string,
) {
  const holder = await getHolder(clerkUserId);
  let normalizedEmail = normalizeClaimEmail(email ?? holder.email);
  if (claimId) {
    if (!invitationToken) {
      throw new CredentialLifecycleError("The invitation token is required.", 400);
    }
    const [invitation] = await db
      .select({ recipientEmail: credentialClaimTokens.recipientEmail })
      .from(credentialClaimTokens)
      .innerJoin(credentialClaims, eq(credentialClaimTokens.claimId, credentialClaims.id))
      .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
      .where(
        and(
          eq(credentialClaimTokens.claimId, claimId),
          eq(credentialClaimTokens.tokenHash, hashToken(invitationToken)),
          gt(credentialClaimTokens.expiresAt, new Date()),
          isNull(credentialClaimTokens.usedAt),
          isNull(credentialClaimTokens.revokedAt),
          eq(credentialClaims.status, "requested"),
          eq(certificates.status, "issued"),
          isNull(certificates.revokedAt),
        ),
      )
      .limit(1);
    if (!invitation) {
      throw new CredentialLifecycleError("Invitation is invalid or expired.", 400);
    }
    normalizedEmail = normalizeClaimEmail(invitation.recipientEmail);
  }
  const isAccountEmail =
    normalizedEmail === normalizeClaimEmail(holder.email);
  const result = await db.transaction(async (transaction) => {
    const [latestOtp] = await transaction
      .select()
      .from(holderEmailOtps)
      .where(eq(holderEmailOtps.userId, holder.id))
      .orderBy(desc(holderEmailOtps.createdAt))
      .limit(1)
      .for("update");
    if (
      !latestOtp ||
      latestOtp.expiresAt <= new Date() ||
      latestOtp.consumedAt !== null ||
      latestOtp.verifiedAt !== null ||
      latestOtp.proofHash !== null ||
      latestOtp.attempts >= 5
    ) {
      throw new CredentialLifecycleError(
        "The verification code is invalid, expired, or no longer available.",
        400,
      );
    }

    if (!matchesClaimEmailOtp(otp, normalizedEmail, latestOtp.otpHash)) {
      const [updated] = await transaction
        .update(holderEmailOtps)
        .set({ attempts: sql`${holderEmailOtps.attempts} + 1` })
        .where(
          and(
            eq(holderEmailOtps.id, latestOtp.id),
            lt(holderEmailOtps.attempts, 5),
            isNull(holderEmailOtps.consumedAt),
            isNull(holderEmailOtps.verifiedAt),
            isNull(holderEmailOtps.proofHash),
          ),
        )
        .returning({ id: holderEmailOtps.id });
      if (!updated) {
        throw new CredentialLifecycleError(
          "The verification code is no longer available.",
          409,
        );
      }
      return { verified: false };
    }

    const verifiedAt = new Date();
    const [updated] = await transaction
      .update(holderEmailOtps)
      .set({
        verifiedAt,
        proofHash: hashClaimEmail(normalizedEmail),
        proofExpiresAt: new Date(verifiedAt.getTime() + 10 * 60_000),
        claimId: claimId ?? null,
      })
      .where(
        and(
          eq(holderEmailOtps.id, latestOtp.id),
          isNull(holderEmailOtps.consumedAt),
          isNull(holderEmailOtps.verifiedAt),
          isNull(holderEmailOtps.proofHash),
          gt(holderEmailOtps.expiresAt, verifiedAt),
          lt(holderEmailOtps.attempts, 5),
        ),
      )
      .returning({ id: holderEmailOtps.id });
    if (!updated) {
      throw new CredentialLifecycleError(
        "The verification code is no longer available.",
        409,
      );
    }
    return { verified: true };
  });
  if (!result.verified) {
    throw new CredentialLifecycleError("The verification code is incorrect.", 400);
  }
  return {
    message: isAccountEmail
      ? "Registered email verified successfully."
      : "Email address verified successfully.",
  };
}

export async function publicVerifyInvitationToken(claimId: number, token: string) {
  const [match] = await db
    .select({
      certificateId: certificates.certificateId,
      title: certificates.title,
      issuerName: users.institutionName,
      recipientEmail: credentialClaimTokens.recipientEmail,
    })
    .from(credentialClaimTokens)
    .innerJoin(credentialClaims, eq(credentialClaimTokens.claimId, credentialClaims.id))
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .innerJoin(users, eq(certificates.issuerId, users.id))
    .where(
      and(
        eq(credentialClaimTokens.claimId, claimId),
        eq(credentialClaimTokens.tokenHash, hashToken(token)),
        gt(credentialClaimTokens.expiresAt, new Date()),
        isNull(credentialClaimTokens.usedAt),
        isNull(credentialClaimTokens.revokedAt),
        eq(credentialClaims.status, "requested"),
        eq(certificates.status, "issued"),
        isNull(certificates.revokedAt),
      ),
    )
    .limit(1);
  if (!match) {
    throw new CredentialLifecycleError(
      "Invitation is invalid, expired, already used, or revoked.",
      400,
    );
  }
  return {
    claimId,
    certificateId: match.certificateId,
    title: match.title,
    institutionName: match.issuerName,
    recipientEmailMasked: maskHolderEmail(match.recipientEmail),
  };
}

export async function verifyInvitationToken(
  clerkUserId: string,
  claimId: number,
  token: string,
) {
  const holder = await getHolder(clerkUserId);
  return db.transaction(async (transaction) => {
    const [match] = await transaction
      .select({
        token: credentialClaimTokens,
        claim: credentialClaims,
        certificateId: certificates.certificateId,
        title: certificates.title,
        issuerName: users.institutionName,
        recipientEmail: credentialClaimTokens.recipientEmail,
      })
      .from(credentialClaimTokens)
      .innerJoin(credentialClaims, eq(credentialClaimTokens.claimId, credentialClaims.id))
      .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
      .innerJoin(users, eq(certificates.issuerId, users.id))
      .where(
        and(
          eq(credentialClaimTokens.claimId, claimId),
          eq(credentialClaimTokens.tokenHash, hashToken(token)),
          gt(credentialClaimTokens.expiresAt, new Date()),
          isNull(credentialClaimTokens.usedAt),
          isNull(credentialClaimTokens.revokedAt),
          eq(credentialClaims.status, "requested"),
          eq(certificates.status, "issued"),
          isNull(certificates.revokedAt),
        ),
      )
      .limit(1)
      .for("update");
    if (!match) {
      throw new CredentialLifecycleError(
        "Invitation is invalid, expired, already used, or belongs to a different account.",
        400,
      );
    }

    const [proof] = await transaction
      .select()
      .from(holderEmailOtps)
      .where(
        and(
          eq(holderEmailOtps.userId, holder.id),
          eq(holderEmailOtps.proofHash, hashClaimEmail(match.recipientEmail)),
          isNotNull(holderEmailOtps.verifiedAt),
          isNull(holderEmailOtps.consumedAt),
          gt(holderEmailOtps.proofExpiresAt, new Date()),
          or(
            isNull(holderEmailOtps.claimId),
            eq(holderEmailOtps.claimId, claimId),
          ),
        ),
      )
      .orderBy(desc(holderEmailOtps.verifiedAt))
      .limit(1)
      .for("update");
    if (!proof) {
      throw new CredentialLifecycleError(
        "Verify your registered account email before claiming this certificate.",
        403,
      );
    }

    const [boundProof] = await transaction
      .update(holderEmailOtps)
      .set({ claimId })
      .where(
        and(
          eq(holderEmailOtps.id, proof.id),
          eq(holderEmailOtps.userId, holder.id),
          isNotNull(holderEmailOtps.verifiedAt),
          isNull(holderEmailOtps.consumedAt),
          gt(holderEmailOtps.proofExpiresAt, new Date()),
          or(
            isNull(holderEmailOtps.claimId),
            eq(holderEmailOtps.claimId, claimId),
          ),
        ),
      )
      .returning({ id: holderEmailOtps.id });
    if (!boundProof) {
      throw new CredentialLifecycleError(
        "Verify your registered account email before claiming this certificate.",
        403,
      );
    }

    return {
      claimId,
      certificateId: match.certificateId,
      title: match.title,
      institutionName: match.issuerName,
    };
  });
}

export async function verifyClaimCode(clerkUserId: string, code: string) {
  await getHolder(clerkUserId);
  const [match] = await db
    .select({
      claimId: credentialClaimTokens.claimId,
      certificateId: certificates.certificateId,
      title: certificates.title,
      institutionName: users.institutionName,
    })
    .from(credentialClaimTokens)
    .innerJoin(credentialClaims, eq(credentialClaimTokens.claimId, credentialClaims.id))
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .leftJoin(users, eq(certificates.issuerId, users.id))
    .where(
      and(
        eq(credentialClaimTokens.claimCodeHash, hashToken(normalizeClaimCode(code))),
        gt(credentialClaimTokens.expiresAt, new Date()),
        isNull(credentialClaimTokens.usedAt),
        isNull(credentialClaimTokens.revokedAt),
        eq(credentialClaims.status, "requested"),
        eq(certificates.status, "issued"),
        isNull(certificates.revokedAt),
      ),
    )
    .limit(1);
  if (!match) {
    throw new CredentialLifecycleError("Claim code is invalid or expired.", 400);
  }
  return match;
}

async function completeInvitationClaimWithProof(
  clerkUserId: string,
  proof:
    | { kind: "invitation"; claimId: number; token: string }
    | { kind: "code"; code: string },
) {
  const holder = await getHolder(clerkUserId);
  const digest = proof.kind === "invitation"
    ? hashToken(proof.token)
    : hashToken(normalizeClaimCode(proof.code));
  return db.transaction(async (transaction) => {
    const [match] = await transaction
      .select({
        token: credentialClaimTokens,
        claim: credentialClaims,
        certificate: certificates,
        recipientEmail: credentialClaimTokens.recipientEmail,
      })
      .from(credentialClaimTokens)
      .innerJoin(credentialClaims, eq(credentialClaimTokens.claimId, credentialClaims.id))
      .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
      .where(
        and(
          proof.kind === "invitation"
            ? and(
                eq(credentialClaimTokens.claimId, proof.claimId),
                eq(credentialClaimTokens.tokenHash, digest),
              )
            : eq(credentialClaimTokens.claimCodeHash, digest),
          gt(credentialClaimTokens.expiresAt, new Date()),
          isNull(credentialClaimTokens.usedAt),
          isNull(credentialClaimTokens.revokedAt),
          eq(credentialClaims.status, "requested"),
          eq(certificates.status, "issued"),
          isNull(certificates.revokedAt),
        ),
      )
      .for("update");
    if (!match) {
      throw new CredentialLifecycleError(
        proof.kind === "invitation"
          ? "Invitation is invalid, expired, already used, or revoked."
          : "Claim code is invalid or expired.",
        400,
      );
    }
    const now = new Date();
    if (proof.kind === "invitation") {
      const [emailProof] = await transaction
        .select()
        .from(holderEmailOtps)
        .where(
          and(
            eq(holderEmailOtps.userId, holder.id),
            eq(holderEmailOtps.claimId, proof.claimId),
            eq(holderEmailOtps.proofHash, hashClaimEmail(match.recipientEmail)),
            isNotNull(holderEmailOtps.verifiedAt),
            isNull(holderEmailOtps.consumedAt),
            gt(holderEmailOtps.proofExpiresAt, now),
          ),
        )
        .orderBy(desc(holderEmailOtps.verifiedAt))
        .limit(1)
        .for("update");
      if (!emailProof) {
        throw new CredentialLifecycleError(
          "Verify the original issued email or use the claim code from the invitation.",
          403,
        );
      }

      const [consumedProof] = await transaction
        .update(holderEmailOtps)
        .set({ consumedAt: now })
        .where(
          and(
            eq(holderEmailOtps.id, emailProof.id),
            eq(holderEmailOtps.userId, holder.id),
            eq(holderEmailOtps.claimId, proof.claimId),
            isNotNull(holderEmailOtps.verifiedAt),
            isNull(holderEmailOtps.consumedAt),
            gt(holderEmailOtps.proofExpiresAt, now),
          ),
        )
        .returning({ id: holderEmailOtps.id });
      if (!consumedProof) {
        throw new CredentialLifecycleError(
          "Email verification proof is no longer available.",
          403,
        );
      }
    }

    const [consumedInvitation] = await transaction
      .update(credentialClaimTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(credentialClaimTokens.id, match.token.id),
          proof.kind === "invitation"
            ? and(
                eq(credentialClaimTokens.claimId, proof.claimId),
                eq(credentialClaimTokens.tokenHash, digest),
              )
            : eq(credentialClaimTokens.claimCodeHash, digest),
          gt(credentialClaimTokens.expiresAt, now),
          isNull(credentialClaimTokens.usedAt),
          isNull(credentialClaimTokens.revokedAt),
        ),
      )
      .returning({ id: credentialClaimTokens.id });
    if (!consumedInvitation) {
      throw new CredentialLifecycleError("Invitation has already been used.", 409);
    }

    const [updatedClaim] = await transaction
      .update(credentialClaims)
      .set({
        holderId: holder.id,
        status: "claimed",
        claimMethod: proof.kind === "invitation" ? "issuer_invitation" : "issuer_claim_code",
        claimedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(credentialClaims.id, match.claim.id),
          eq(credentialClaims.status, "requested"),
        ),
      )
      .returning({ id: credentialClaims.id });
    if (!updatedClaim) {
      throw new CredentialLifecycleError(
        "Credential claim is no longer available.",
        409,
      );
    }
    await transaction
      .insert(credentialSharingSettings)
      .values({ claimId: match.claim.id })
      .onConflictDoNothing();
    await transaction.insert(certificateAuditLogs).values({
      actorId: holder.id,
      certificateRowId: match.certificate.id,
      action: "claim.completed",
      metadata: { claimId: match.claim.id, method: proof.kind },
    });
    return { certificateId: match.certificate.certificateId, status: "claimed" };
  });
}

export async function completeInvitationClaim(
  clerkUserId: string,
  claimId: number,
  token: string,
) {
  return completeInvitationClaimWithProof(clerkUserId, {
    kind: "invitation",
    claimId,
    token,
  });
}

export async function completeClaimCode(clerkUserId: string, code: string) {
  return completeInvitationClaimWithProof(clerkUserId, { kind: "code", code });
}

export async function requestCredentialDiscovery(
  clerkUserId: string,
  input: { institutionName: string; institutionReference: string },
) {
  const holder = await getHolder(clerkUserId);
  const [issuer] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.role, "issuer"),
        eq(users.isActive, true),
        ilike(users.institutionName, input.institutionName.trim()),
      ),
    )
    .limit(1);
  if (issuer) {
    const [recipient] = await db
      .select({ id: recipientRecords.id })
      .from(recipientRecords)
      .where(
        and(
          eq(recipientRecords.issuerId, issuer.id),
          eq(recipientRecords.institutionReference, input.institutionReference.trim()),
          eq(recipientRecords.email, holder.email.toLowerCase()),
          isNotNull(recipientRecords.emailVerifiedAt),
        ),
      )
      .limit(1);
    if (recipient) {
      const matches = await db
        .select({ id: certificates.id })
        .from(certificates)
        .where(
          and(
            eq(certificates.recipientId, recipient.id),
            eq(certificates.status, "issued"),
          ),
        )
        .limit(100);
      for (const certificate of matches) {
        const [claim] = await db
          .insert(credentialClaims)
          .values({
            certificateRowId: certificate.id,
            recipientId: recipient.id,
            holderId: holder.id,
            status: "requested",
            claimMethod: "institution_search",
            evidenceCategory: "institution_reference_and_verified_email",
          })
          .onConflictDoNothing()
          .returning({ id: credentialClaims.id });
        if (claim) {
          await db.insert(certificateAuditLogs).values({
            actorId: holder.id,
            certificateRowId: certificate.id,
            action: "claim.discovery_requested",
            metadata: { claimId: claim.id },
          });
        }
      }
    }
  }
  return { requestReceived: true };
}

export async function listHolderCredentials(clerkUserId: string) {
  const holder = await getHolder(clerkUserId);
  return db
    .select({
      claimId: credentialClaims.id,
      certificateId: certificates.certificateId,
      certificateNumber: certificates.certificateNumber,
      title: certificates.title,
      course: certificates.course,
      certificateType: certificates.certificateType,
      issueDate: certificates.issueDate,
      claimedAt: credentialClaims.claimedAt,
      status: certificates.status,
      institutionName: users.institutionName,
      visibility: credentialSharingSettings.visibility,
      pdfDownloadPolicy: credentialSharingSettings.pdfDownloadPolicy,
      showRecipientName: credentialSharingSettings.showRecipientName,
    })
    .from(credentialClaims)
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .leftJoin(credentialSharingSettings, eq(credentialSharingSettings.claimId, credentialClaims.id))
    .leftJoin(users, eq(certificates.issuerId, users.id))
    .where(
      and(
        eq(credentialClaims.holderId, holder.id),
        eq(credentialClaims.status, "claimed"),
      ),
    )
    .orderBy(desc(credentialClaims.claimedAt));
}

export async function getHolderCredential(
  clerkUserId: string,
  certificateId: string,
) {
  const holder = await getHolder(clerkUserId);
  const [credential] = await db
    .select({
      claimId: credentialClaims.id,
      certificate: certificates,
      institutionName: users.institutionName,
      settings: credentialSharingSettings,
      structured: structuredCredentials,
    })
    .from(credentialClaims)
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .leftJoin(credentialSharingSettings, eq(credentialSharingSettings.claimId, credentialClaims.id))
    .leftJoin(users, eq(certificates.issuerId, users.id))
    .leftJoin(structuredCredentials, eq(structuredCredentials.certificateRowId, certificates.id))
    .where(
      and(
        eq(certificates.certificateId, certificateId),
        eq(credentialClaims.holderId, holder.id),
        eq(credentialClaims.status, "claimed"),
      ),
    )
    .limit(1);
  if (!credential) {
    throw new CredentialLifecycleError("Credential not found.", 404);
  }
  const {
    storageKey,
    verificationUrl,
    ...safeCertificate
  } = credential.certificate;
  void storageKey;
  void verificationUrl;
  return {
    claimId: credential.claimId,
    certificate: safeCertificate,
    institutionName: credential.institutionName,
    sharing: credential.settings,
    structuredCredentialAvailable: Boolean(credential.structured),
  };
}

export async function updateHolderSharing(
  clerkUserId: string,
  certificateId: string,
  input: {
    visibility: "public" | "unlisted" | "private";
    pdfDownloadPolicy: "private" | "link" | "public";
    showRecipientName: boolean;
    allowStructuredExport: boolean;
  },
) {
  const holder = await getHolder(clerkUserId);
  return db.transaction(async (transaction) => {
    const [claim] = await transaction
      .select({
        id: credentialClaims.id,
        certificateRowId: certificates.id,
      })
      .from(credentialClaims)
      .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
      .where(
        and(
          eq(certificates.certificateId, certificateId),
          eq(credentialClaims.holderId, holder.id),
          eq(credentialClaims.status, "claimed"),
        ),
      )
      .limit(1);
    if (!claim) {
      throw new CredentialLifecycleError("Credential not found.", 404);
    }
    const [settings] = await transaction
      .insert(credentialSharingSettings)
      .values({ claimId: claim.id, ...input, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: credentialSharingSettings.claimId,
        set: { ...input, updatedAt: new Date() },
      })
      .returning();
    await transaction
      .update(credentialShareLinks)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(credentialShareLinks.claimId, claim.id),
          isNull(credentialShareLinks.revokedAt),
        ),
      );
    await transaction.insert(certificateAuditLogs).values({
      actorId: holder.id,
      certificateRowId: claim.certificateRowId,
      action: "credential.sharing_updated",
      metadata: {
        visibility: input.visibility,
        pdfDownloadPolicy: input.pdfDownloadPolicy,
        showRecipientName: input.showRecipientName ? 1 : 0,
        allowStructuredExport: input.allowStructuredExport ? 1 : 0,
      },
    });
    return settings;
  });
}

export async function createHolderShareLink(
  clerkUserId: string,
  certificateId: string,
  expiresInDays: number,
  allowPdfDownload: boolean,
) {
  const holder = await getHolder(clerkUserId);
  const [claim] = await db
    .select({ claimId: credentialClaims.id, rowId: certificates.id })
    .from(credentialClaims)
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .where(
      and(
        eq(certificates.certificateId, certificateId),
        eq(credentialClaims.holderId, holder.id),
        eq(credentialClaims.status, "claimed"),
      ),
    )
    .limit(1);
  if (!claim) throw new CredentialLifecycleError("Credential not found.", 404);
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
  const [link] = await db
    .insert(credentialShareLinks)
    .values({
      claimId: claim.claimId,
      tokenHash: hashToken(token),
      allowPdfDownload,
      expiresAt,
    })
    .returning({ id: credentialShareLinks.id });
  if (!link) throw new CredentialLifecycleError("Share link could not be created.", 500);
  await db.insert(certificateAuditLogs).values({
    actorId: holder.id,
    certificateRowId: claim.rowId,
    action: "credential.share_link_created",
    metadata: { linkId: link.id, expiresAt: expiresAt.toISOString() },
  });
  const frontendBase =
    process.env.PUBLIC_CREDENTIAL_URL?.trim() ??
    process.env.FRONTEND_URL?.split(",")[0]?.trim() ??
    "http://localhost:5173";
  return {
    id: link.id,
    url: `${frontendBase.replace(/\/+$/, "")}/credentials/${encodeURIComponent(certificateId)}?share=${encodeURIComponent(token)}`,
    expiresAt,
    allowPdfDownload,
  };
}

export async function revokeHolderShareLink(
  clerkUserId: string,
  certificateId: string,
  linkId: number,
) {
  const holder = await getHolder(clerkUserId);
  const [link] = await db
    .select({ link: credentialShareLinks, rowId: certificates.id })
    .from(credentialShareLinks)
    .innerJoin(credentialClaims, eq(credentialShareLinks.claimId, credentialClaims.id))
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .where(
      and(
        eq(credentialShareLinks.id, linkId),
        eq(certificates.certificateId, certificateId),
        eq(credentialClaims.holderId, holder.id),
        eq(credentialClaims.status, "claimed"),
      ),
    )
    .limit(1);
  if (!link) throw new CredentialLifecycleError("Share link not found.", 404);
  await db
    .update(credentialShareLinks)
    .set({ revokedAt: new Date() })
    .where(eq(credentialShareLinks.id, linkId));
  await db.insert(certificateAuditLogs).values({
    actorId: holder.id,
    certificateRowId: link.rowId,
    action: "credential.share_link_revoked",
    metadata: { linkId },
  });
}

export async function listHolderShareLinks(
  clerkUserId: string,
  certificateId: string,
) {
  const holder = await getHolder(clerkUserId);
  const [claim] = await db
    .select({ id: credentialClaims.id })
    .from(credentialClaims)
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .where(
      and(
        eq(certificates.certificateId, certificateId),
        eq(credentialClaims.holderId, holder.id),
        eq(credentialClaims.status, "claimed"),
      ),
    )
    .limit(1);
  if (!claim) throw new CredentialLifecycleError("Credential not found.", 404);
  return db
    .select({
      id: credentialShareLinks.id,
      allowPdfDownload: credentialShareLinks.allowPdfDownload,
      expiresAt: credentialShareLinks.expiresAt,
      revokedAt: credentialShareLinks.revokedAt,
      createdAt: credentialShareLinks.createdAt,
    })
    .from(credentialShareLinks)
    .where(eq(credentialShareLinks.claimId, claim.id))
    .orderBy(desc(credentialShareLinks.createdAt));
}

export async function authorizeHolderPdf(
  clerkUserId: string,
  certificateId: string,
) {
  const holder = await getHolder(clerkUserId);
  const [certificate] = await db
    .select()
    .from(certificates)
    .innerJoin(credentialClaims, eq(credentialClaims.certificateRowId, certificates.id))
    .where(
      and(
        eq(certificates.certificateId, certificateId),
        eq(credentialClaims.holderId, holder.id),
        eq(credentialClaims.status, "claimed"),
      ),
    )
    .limit(1);
  if (!certificate) throw new CredentialLifecycleError("Credential not found.", 404);
  return certificate.certificates;
}

export async function getHolderCertificatePdf(
  clerkUserId: string,
  certificateId: string,
): Promise<typeof certificates.$inferSelect & { storageKey: string }> {
  const certificate = await authorizeHolderPdf(clerkUserId, certificateId);
  if (
    certificate.status !== "issued" &&
    certificate.status !== "revoked" &&
    certificate.status !== "expired"
  ) {
    throw new CredentialLifecycleError(
      "The original file is not available until issuance is confirmed.",
      409,
    );
  }
  const storageKey = certificate.storageKey;
  if (!storageKey) {
    throw new CredentialLifecycleError("Credential file is unavailable.", 404);
  }
  return { ...certificate, storageKey };
}

export async function authorizePublicCredential(
  certificateId: string,
  shareToken?: string,
) {
  const [record] = await db
    .select({
      id: certificates.id,
      claimId: credentialClaims.id,
      visibility: credentialSharingSettings.visibility,
      pdfPolicy: credentialSharingSettings.pdfDownloadPolicy,
      showRecipientName: credentialSharingSettings.showRecipientName,
    })
    .from(certificates)
    .leftJoin(credentialClaims, eq(credentialClaims.certificateRowId, certificates.id))
    .leftJoin(credentialSharingSettings, eq(credentialSharingSettings.claimId, credentialClaims.id))
    .where(eq(certificates.certificateId, certificateId))
    .limit(1);
  if (!record) throw new CredentialLifecycleError("Credential not found.", 404);

  const link = shareToken
    ? (
        await db
          .select({ allowPdfDownload: credentialShareLinks.allowPdfDownload })
          .from(credentialShareLinks)
          .where(
            and(
              eq(credentialShareLinks.claimId, record.claimId ?? -1),
              eq(credentialShareLinks.tokenHash, hashToken(shareToken)),
              gt(credentialShareLinks.expiresAt, new Date()),
              isNull(credentialShareLinks.revokedAt),
            ),
          )
          .limit(1)
      )[0]
    : undefined;
  if (shareToken && !link) {
    throw new CredentialLifecycleError("Share link is invalid or expired.", 404);
  }
  if (
    record.claimId &&
    record.visibility === "private" &&
    !link
  ) {
    throw new CredentialLifecycleError("Credential is private.", 404);
  }
  return {
    claimId: record.claimId,
    visibility: record.visibility ?? "unlisted",
    pdfPolicy: record.pdfPolicy ?? "private",
    showRecipientName: record.showRecipientName ?? false,
    shareAllowsPdf: link?.allowPdfDownload ?? false,
  };
}

export async function getClaimStatusForIssuer(
  clerkUserId: string,
  certificateId: string,
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  const [row] = await db
    .select({
      status: credentialClaims.status,
      claimMethod: credentialClaims.claimMethod,
      claimedAt: credentialClaims.claimedAt,
      deliveryStatus: invitationOutbox.status,
    })
    .from(certificates)
    .leftJoin(credentialClaims, eq(credentialClaims.certificateRowId, certificates.id))
    .leftJoin(invitationOutbox, eq(invitationOutbox.claimId, credentialClaims.id))
    .where(
      and(
        eq(certificates.certificateId, certificateId),
        eq(certificates.issuerId, issuer.id),
      ),
    )
    .orderBy(desc(invitationOutbox.createdAt))
    .limit(1);
  if (!row) throw new CredentialLifecycleError("Credential not found.", 404);
  return row;
}

export async function listHolderClaimRequests(clerkUserId: string) {
  const holder = await getHolder(clerkUserId);
  return db
    .select({
      claimId: credentialClaims.id,
      certificateId: certificates.certificateId,
      title: certificates.title,
      institutionName: users.institutionName,
      status: credentialClaims.status,
      claimMethod: credentialClaims.claimMethod,
      createdAt: credentialClaims.createdAt,
    })
    .from(credentialClaims)
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .leftJoin(users, eq(certificates.issuerId, users.id))
    .where(
      and(
        eq(credentialClaims.holderId, holder.id),
        or(
          eq(credentialClaims.status, "requested"),
          eq(credentialClaims.status, "rejected"),
          eq(credentialClaims.status, "claimed"),
        ),
      ),
    )
    .orderBy(desc(credentialClaims.createdAt));
}

export async function listHolderInvitations(clerkUserId: string) {
  const holder = await getHolder(clerkUserId);
  return db
    .select({
      claimId: credentialClaimTokens.claimId,
      certificateId: certificates.certificateId,
      title: certificates.title,
      institutionName: users.institutionName,
      expiresAt: credentialClaimTokens.expiresAt,
      usedAt: credentialClaimTokens.usedAt,
      revokedAt: credentialClaimTokens.revokedAt,
      claimStatus: credentialClaims.status,
    })
    .from(credentialClaimTokens)
    .innerJoin(credentialClaims, eq(credentialClaimTokens.claimId, credentialClaims.id))
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .leftJoin(users, eq(certificates.issuerId, users.id))
    .where(
      and(
        eq(credentialClaimTokens.recipientEmail, holder.email.toLowerCase()),
        or(
          eq(credentialClaims.status, "requested"),
          eq(credentialClaims.status, "claimed"),
        ),
      ),
    )
    .orderBy(desc(credentialClaimTokens.createdAt));
}

export async function listHolderDiscoverableCertificates(
  clerkUserId: string,
  email?: string,
) {
  const now = new Date();
  return db.transaction(async (transaction) => {
    const holder = await getHolder(clerkUserId, transaction);
    const normalizedEmail = normalizeClaimEmail(email ?? holder.email);
    const expectedProofHash = hashClaimEmail(normalizedEmail);
    const proofEmailCondition =
      normalizedEmail === normalizeClaimEmail(holder.email)
        ? or(
            eq(holderEmailOtps.proofHash, expectedProofHash),
            and(
              isNull(holderEmailOtps.proofHash),
              isNotNull(holderEmailOtps.verifiedAt),
            ),
          )
        : eq(holderEmailOtps.proofHash, expectedProofHash);
    const [proof] = await transaction
      .select({ id: holderEmailOtps.id })
      .from(holderEmailOtps)
      .where(
        and(
          eq(holderEmailOtps.userId, holder.id),
          proofEmailCondition,
          isNull(holderEmailOtps.consumedAt),
          gt(holderEmailOtps.proofExpiresAt, now),
        ),
      )
      .orderBy(desc(holderEmailOtps.createdAt))
      .limit(1)
      .for("update");
    if (!proof) {
      throw new CredentialLifecycleError(
        "Verify the email address before discovering certificates.",
        403,
      );
    }

    return transaction
      .select({
        certificateId: certificates.certificateId,
        title: certificates.title,
        institutionName: users.institutionName,
        issueDate: certificates.issueDate,
        expiryDate: certificates.expiryDate,
      })
      .from(certificates)
      .innerJoin(
        recipientRecords,
        eq(certificates.recipientId, recipientRecords.id),
      )
      .leftJoin(users, eq(certificates.issuerId, users.id))
      .leftJoin(
        credentialClaims,
        eq(credentialClaims.certificateRowId, certificates.id),
      )
      .where(
        and(
          eq(certificates.status, "issued"),
          sql`lower(trim(${recipientRecords.email})) = ${normalizedEmail}`,
          or(
            isNull(credentialClaims.id),
            and(
              eq(credentialClaims.status, "requested"),
              eq(credentialClaims.claimMethod, "issuer_invitation"),
              isNull(credentialClaims.holderId),
            ),
          ),
        ),
      )
      .orderBy(desc(certificates.issuedAt));
  });
}

export async function claimHolderDiscoveredCertificate(
  clerkUserId: string,
  certificateId: string,
  email?: string,
) {
  return db.transaction(async (transaction) => {
    const holder = await getHolder(clerkUserId, transaction);
    const now = new Date();
    const [lockedHolder] = await transaction
      .select({ id: users.id, email: users.email })
      .from(users)
      .where(
        and(
          eq(users.id, holder.id),
          eq(users.role, "holder"),
          eq(users.isActive, true),
        ),
      )
      .for("update");
    if (!lockedHolder) {
      throw new CredentialLifecycleError("An active holder account is required.", 403);
    }
    const normalizedEmail = normalizeClaimEmail(email ?? lockedHolder.email);
    const expectedProofHash = hashClaimEmail(normalizedEmail);
    const proofEmailCondition =
      normalizedEmail === normalizeClaimEmail(lockedHolder.email)
        ? or(
            eq(holderEmailOtps.proofHash, expectedProofHash),
            and(
              isNull(holderEmailOtps.proofHash),
              isNotNull(holderEmailOtps.verifiedAt),
            ),
          )
        : eq(holderEmailOtps.proofHash, expectedProofHash);

    const [certificate] = await transaction
      .select({
        id: certificates.id,
        certificateId: certificates.certificateId,
        status: certificates.status,
        recipientId: recipientRecords.id,
        recipientEmail: recipientRecords.email,
      })
      .from(certificates)
      .innerJoin(
        recipientRecords,
        eq(certificates.recipientId, recipientRecords.id),
      )
      .where(eq(certificates.certificateId, certificateId))
      .for("update");
    if (
      !certificate ||
      certificate.status !== "issued" ||
      certificate.recipientEmail?.trim().toLowerCase() !== normalizedEmail
    ) {
      throw new CredentialLifecycleError("Eligible certificate not found.", 404);
    }

    let [claim] = await transaction
      .select()
      .from(credentialClaims)
      .where(eq(credentialClaims.certificateRowId, certificate.id))
      .for("update");
    if (claim) {
      if (
        claim.status !== "requested" ||
        claim.claimMethod !== "issuer_invitation" ||
        claim.holderId !== null
      ) {
        throw new CredentialLifecycleError(
          "This certificate has already been claimed or is not eligible.",
          409,
        );
      }
    }

    const [proof] = await transaction
      .select()
      .from(holderEmailOtps)
      .where(
        and(
          eq(holderEmailOtps.userId, holder.id),
          proofEmailCondition,
          isNull(holderEmailOtps.consumedAt),
          gt(holderEmailOtps.proofExpiresAt, now),
        ),
      )
      .orderBy(desc(holderEmailOtps.createdAt))
      .limit(1)
      .for("update");
    if (!proof) {
      throw new CredentialLifecycleError(
        "Verify the email address before claiming this certificate.",
        403,
      );
    }
    if (proof.claimId !== null && proof.claimId !== claim?.id) {
      throw new CredentialLifecycleError(
        "This email verification proof is already bound to another claim.",
        409,
      );
    }

    let createdClaim = false;
    if (!claim) {
      [claim] = await transaction
        .insert(credentialClaims)
        .values({
          certificateRowId: certificate.id,
          recipientId: certificate.recipientId,
          holderId: holder.id,
          status: "claimed",
          claimMethod: "verified_email_discovery",
          claimedAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning();
      createdClaim = claim !== undefined;
      if (!claim) {
        [claim] = await transaction
          .select()
          .from(credentialClaims)
          .where(eq(credentialClaims.certificateRowId, certificate.id))
          .for("update");
      }
    }

    if (!claim) {
      throw new CredentialLifecycleError(
        "This certificate has already been claimed or is not eligible.",
        409,
      );
    }

    if (createdClaim) {
      if (claim.status !== "claimed" || claim.holderId !== holder.id) {
        throw new CredentialLifecycleError(
          "This certificate has already been claimed or is not eligible.",
          409,
        );
      }
    } else {
      if (
        claim.status !== "requested" ||
        claim.claimMethod !== "issuer_invitation" ||
        claim.holderId !== null
      ) {
        throw new CredentialLifecycleError(
          "This certificate has already been claimed or is not eligible.",
          409,
        );
      }
      const [updatedClaim] = await transaction
        .update(credentialClaims)
        .set({
          holderId: holder.id,
          status: "claimed",
          claimedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(credentialClaims.id, claim.id),
            eq(credentialClaims.status, "requested"),
            isNull(credentialClaims.holderId),
            eq(credentialClaims.claimMethod, "issuer_invitation"),
          ),
        )
        .returning();
      if (!updatedClaim) {
        throw new CredentialLifecycleError(
          "This certificate has already been claimed or is not eligible.",
          409,
        );
      }
      claim = updatedClaim;
    }

    const consumedAt = new Date();
    const consumedProofEmailCondition =
      proof.proofHash === null
        ? and(
            isNull(holderEmailOtps.proofHash),
            isNotNull(holderEmailOtps.verifiedAt),
          )
        : eq(holderEmailOtps.proofHash, expectedProofHash);
    const [consumedProof] = await transaction
      .update(holderEmailOtps)
      .set({ consumedAt })
      .where(
        and(
          eq(holderEmailOtps.id, proof.id),
          eq(holderEmailOtps.userId, holder.id),
          consumedProofEmailCondition,
          isNull(holderEmailOtps.consumedAt),
          gt(holderEmailOtps.proofExpiresAt, consumedAt),
          proof.claimId === null
            ? isNull(holderEmailOtps.claimId)
            : eq(holderEmailOtps.claimId, proof.claimId),
        ),
      )
      .returning({ id: holderEmailOtps.id });
    if (!consumedProof) {
      throw new CredentialLifecycleError(
        "Email verification proof is no longer available.",
        403,
      );
    }

    await transaction
      .insert(credentialSharingSettings)
      .values({ claimId: claim.id })
      .onConflictDoNothing();
    await transaction.insert(certificateAuditLogs).values({
      actorId: holder.id,
      certificateRowId: certificate.id,
      action: "claim.completed",
      metadata: { claimId: claim.id },
    });
    return { certificateId: certificate.certificateId, status: "claimed" };
  });
}

export async function searchHolderCertificatesByInstitution(
  clerkUserId: string,
  institutionName: string,
  holderFullName: string,
  identification: {
    institutionReference?: string | undefined;
    prn?: string | undefined;
    seatNumber?: string | undefined;
    dateOfBirth?: string | undefined;
    motherName?: string | undefined;
  } = {},
) {
  await getHolder(clerkUserId);
  const normalizedInstitution = institutionName.trim().toLowerCase();
  const normalizedHolderName = holderFullName.trim().toLowerCase();
  const institutionReference = identification.institutionReference?.trim();

  const baseConditions = [
    eq(certificates.status, "issued"),
    isNull(certificates.revokedAt),
    sql`lower(trim(${users.institutionName})) = ${normalizedInstitution}`,
  ];

  if (institutionReference) {
    baseConditions.push(
      sql`lower(trim(${recipientRecords.institutionReference})) = ${institutionReference.toLowerCase()}`
    );
  } else {
    const prn = identification.prn?.trim();
    const seatNumber = identification.seatNumber?.trim();
    if (prn) {
      baseConditions.push(
        sql`lower(trim(coalesce(${recipientRecords.academicDetails}->>'prn', ${recipientRecords.academicDetails}->>'PRN', ${recipientRecords.academicDetails}->>'enrollmentNumber', ''))) = ${prn.toLowerCase()}`
      );
    }
    if (seatNumber) {
      baseConditions.push(
        sql`lower(trim(coalesce(${recipientRecords.academicDetails}->>'seatNumber', ${recipientRecords.academicDetails}->>'rollNumber', ''))) = ${seatNumber.toLowerCase()}`
      );
    }
    if (normalizedHolderName) {
      baseConditions.push(
        sql`lower(trim(${recipientRecords.recipientName})) = ${normalizedHolderName}`
      );
    }
    if (identification.dateOfBirth?.trim()) {
      baseConditions.push(
        sql`trim(coalesce(${recipientRecords.academicDetails}->>'dateOfBirth', ${recipientRecords.academicDetails}->>'dob', '')) = ${identification.dateOfBirth.trim()}`
      );
    }
    if (identification.motherName?.trim()) {
      baseConditions.push(
        sql`lower(trim(coalesce(${recipientRecords.academicDetails}->>'motherName', ''))) = ${identification.motherName.trim().toLowerCase()}`
      );
    }
  }

  return db
    .select({
      certificateId: certificates.certificateId,
      title: certificates.title,
      institutionName: users.institutionName,
      issueDate: certificates.issueDate,
      expiryDate: certificates.expiryDate,
    })
    .from(certificates)
    .innerJoin(
      recipientRecords,
      eq(certificates.recipientId, recipientRecords.id),
    )
    .innerJoin(users, eq(certificates.issuerId, users.id))
    .leftJoin(
      credentialClaims,
      eq(credentialClaims.certificateRowId, certificates.id),
    )
    .where(
      and(
        isNull(credentialClaims.id),
        ...baseConditions,
      ),
    )
    .limit(50);
}

async function findInstitutionCertificateForIdentification(
  clerkUserId: string,
  certificateId: string,
  institutionName: string,
  holderFullName: string,
  identification: {
    institutionReference?: string | undefined;
    prn?: string | undefined;
    seatNumber?: string | undefined;
    dateOfBirth?: string | undefined;
    motherName?: string | undefined;
  },
) {
  await getHolder(clerkUserId);
  const [certificate] = await db
    .select({
      id: certificates.id,
      certificateId: certificates.certificateId,
      title: certificates.title,
      institutionName: users.institutionName,
      recipientId: recipientRecords.id,
      recipientName: recipientRecords.recipientName,
      recipientEmail: recipientRecords.email,
      institutionReference: recipientRecords.institutionReference,
      academicDetails: recipientRecords.academicDetails,
    })
    .from(certificates)
    .innerJoin(recipientRecords, eq(certificates.recipientId, recipientRecords.id))
    .innerJoin(users, eq(certificates.issuerId, users.id))
    .leftJoin(credentialClaims, eq(credentialClaims.certificateRowId, certificates.id))
    .where(
      and(
        eq(certificates.certificateId, certificateId.trim()),
        eq(certificates.status, "issued"),
        isNull(certificates.revokedAt),
        isNull(credentialClaims.id),
        sql`lower(trim(${users.institutionName})) = ${institutionName.trim().toLowerCase()}`,
      ),
    )
    .limit(1);

  if (!certificate) {
    throw new CredentialLifecycleError("Eligible certificate not found.", 404);
  }
  if (
    !identification.institutionReference &&
    holderFullName.trim() &&
    certificate.recipientName.trim().toLowerCase() !== holderFullName.trim().toLowerCase()
  ) {
    throw new CredentialLifecycleError("Eligible certificate not found.", 404);
  }
  if (identification.institutionReference) {
    if (
      !certificate.institutionReference ||
      certificate.institutionReference.trim().toLowerCase() !==
        identification.institutionReference.trim().toLowerCase()
    ) {
      throw new CredentialLifecycleError("Eligible certificate not found.", 404);
    }
  } else {
    const details = certificate.academicDetails ?? {};
    const prn = String(details.prn ?? details.PRN ?? details.enrollmentNumber ?? "").trim();
    const seat = String(details.seatNumber ?? details.rollNumber ?? "").trim();
    const dob = String(details.dateOfBirth ?? details.dob ?? "").trim();
    const mother = String(details.motherName ?? "").trim();
    if (
      (identification.prn && prn.toLowerCase() !== identification.prn.trim().toLowerCase()) ||
      (identification.seatNumber && seat.toLowerCase() !== identification.seatNumber.trim().toLowerCase()) ||
      (identification.dateOfBirth && dob !== identification.dateOfBirth.trim()) ||
      (identification.motherName && mother.toLowerCase() !== identification.motherName.trim().toLowerCase())
    ) {
      throw new CredentialLifecycleError("Eligible certificate not found.", 404);
    }
  }
  return certificate;
}

export async function sendInstitutionClaimEmailOtp(
  clerkUserId: string,
  certificateId: string,
  institutionName: string,
  holderFullName: string,
  identification: {
    institutionReference?: string | undefined;
    prn?: string | undefined;
    seatNumber?: string | undefined;
    dateOfBirth?: string | undefined;
    motherName?: string | undefined;
  },
) {
  const certificate = await findInstitutionCertificateForIdentification(
    clerkUserId,
    certificateId,
    institutionName,
    holderFullName,
    identification,
  );
  if (!certificate.recipientEmail) {
    throw new CredentialLifecycleError(
      "Institutional approval is required because no original issued email is available.",
      409,
    );
  }
  return sendClaimEmailOtp(clerkUserId, certificate.recipientEmail);
}

export async function verifyInstitutionClaimEmailOtp(
  clerkUserId: string,
  certificateId: string,
  institutionName: string,
  holderFullName: string,
  identification: {
    institutionReference?: string | undefined;
    prn?: string | undefined;
    seatNumber?: string | undefined;
    dateOfBirth?: string | undefined;
    motherName?: string | undefined;
  },
  otp: string,
) {
  const certificate = await findInstitutionCertificateForIdentification(
    clerkUserId,
    certificateId,
    institutionName,
    holderFullName,
    identification,
  );
  if (!certificate.recipientEmail) {
    throw new CredentialLifecycleError("Original issued email verification is unavailable.", 409);
  }
  return verifyClaimEmailOtp(clerkUserId, otp, certificate.recipientEmail);
}

export async function requestInstitutionCertificateApproval(
  clerkUserId: string,
  certificateId: string,
  institutionName: string,
  holderFullName: string,
  identification: {
    institutionReference?: string | undefined;
    prn?: string | undefined;
    seatNumber?: string | undefined;
    dateOfBirth?: string | undefined;
    motherName?: string | undefined;
  },
) {
  return db.transaction(async (transaction) => {
    const holder = await getHolder(clerkUserId, transaction);
    const certificate = await findInstitutionCertificateForIdentification(
      clerkUserId,
      certificateId,
      institutionName,
      holderFullName,
      identification,
    );
    const [existing] = await transaction
      .select({ id: credentialClaims.id })
      .from(credentialClaims)
      .where(eq(credentialClaims.certificateRowId, certificate.id))
      .limit(1)
      .for("update");
    if (existing) {
      throw new CredentialLifecycleError("This certificate already has a claim record.", 409);
    }
    const [claim] = await transaction
      .insert(credentialClaims)
      .values({
        certificateRowId: certificate.id,
        recipientId: certificate.recipientId,
        holderId: holder.id,
        status: "requested",
        claimMethod: "institution_search",
        evidenceCategory: "institution_identification_pending_review",
      })
      .onConflictDoNothing({ target: credentialClaims.certificateRowId })
      .returning({ id: credentialClaims.id });
    if (!claim) {
      throw new CredentialLifecycleError("This certificate already has a claim record.", 409);
    }
    await transaction.insert(certificateAuditLogs).values({
      actorId: holder.id,
      certificateRowId: certificate.id,
      action: "claim.institution_request_submitted",
      metadata: { claimId: claim.id },
    });
    return { claimId: claim.id, status: "requested" as const };
  });
}

export async function claimHolderCertificateByInstitution(
  clerkUserId: string,
  certificateId: string,
  institutionName: string,
  holderFullName: string,
  identification: {
    institutionReference?: string | undefined;
    prn?: string | undefined;
    seatNumber?: string | undefined;
    dateOfBirth?: string | undefined;
    motherName?: string | undefined;
  } = {},
) {
  const normalizedInstitution = institutionName.trim().toLowerCase();
  const normalizedHolderName = holderFullName.trim().toLowerCase();

  return db.transaction(async (transaction) => {
    const holder = await getHolder(clerkUserId, transaction);
    const [lockedHolder] = await transaction
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, holder.id),
          eq(users.role, "holder"),
          eq(users.isActive, true),
        ),
      )
      .for("update");
    if (!lockedHolder) {
      throw new CredentialLifecycleError(
        "An active holder account is required.",
        403,
      );
    }
    const now = new Date();

    const [certificate] = await transaction
      .select({
        id: certificates.id,
        certificateId: certificates.certificateId,
        status: certificates.status,
        recipientId: recipientRecords.id,
        recipientName: recipientRecords.recipientName,
        institutionName: users.institutionName,
        recipientEmail: recipientRecords.email,
        institutionReference: recipientRecords.institutionReference,
        academicDetails: recipientRecords.academicDetails,
      })
      .from(certificates)
      .innerJoin(
        recipientRecords,
        eq(certificates.recipientId, recipientRecords.id),
      )
      .innerJoin(users, eq(certificates.issuerId, users.id))
      .where(eq(certificates.certificateId, certificateId.trim()))
      .for("update");

    if (
      !certificate ||
      certificate.status !== "issued" ||
      (certificate.institutionName ?? "").trim().toLowerCase() !==
        normalizedInstitution ||
      (
        !identification.institutionReference &&
        normalizedHolderName &&
        certificate.recipientName.trim().toLowerCase() !== normalizedHolderName
      )
    ) {
      throw new CredentialLifecycleError(
        "Eligible certificate not found.",
        404,
      );
    }

    if (identification.institutionReference) {
      if (
        !certificate.institutionReference ||
        certificate.institutionReference.trim().toLowerCase() !==
          identification.institutionReference.trim().toLowerCase()
      ) {
        throw new CredentialLifecycleError("Eligible certificate not found.", 404);
      }
    } else if (identification.prn || identification.seatNumber) {
      const details = certificate.academicDetails ?? {};
      const prn = String(details.prn ?? details.PRN ?? details.enrollmentNumber ?? "").trim();
      const seat = String(details.seatNumber ?? details.rollNumber ?? "").trim();
      if (
        (identification.prn && prn.toLowerCase() !== identification.prn.trim().toLowerCase()) ||
        (identification.seatNumber && seat.toLowerCase() !== identification.seatNumber.trim().toLowerCase())
      ) {
        throw new CredentialLifecycleError("Eligible certificate not found.", 404);
      }
    }

    if (!certificate.recipientEmail) {
      throw new CredentialLifecycleError(
        "Institutional ownership verification is required for this certificate.",
        403,
      );
    }
    const [proof] = await transaction
      .select({ id: holderEmailOtps.id })
      .from(holderEmailOtps)
      .where(
        and(
          eq(holderEmailOtps.userId, holder.id),
          eq(holderEmailOtps.proofHash, hashClaimEmail(certificate.recipientEmail)),
          isNotNull(holderEmailOtps.verifiedAt),
          isNull(holderEmailOtps.consumedAt),
          gt(holderEmailOtps.proofExpiresAt, now),
        ),
      )
      .orderBy(desc(holderEmailOtps.createdAt))
      .limit(1)
      .for("update");
    if (!proof) {
      throw new CredentialLifecycleError(
        "Verify ownership through the original issued email before claiming.",
        403,
      );
    }

    const [existingClaim] = await transaction
      .select({ id: credentialClaims.id })
      .from(credentialClaims)
      .where(eq(credentialClaims.certificateRowId, certificate.id))
      .limit(1)
      .for("update");
    if (existingClaim) {
      throw new CredentialLifecycleError(
        "This certificate already has a claim record.",
        409,
      );
    }

    const [consumedProof] = await transaction
      .update(holderEmailOtps)
      .set({ consumedAt: now })
      .where(
        and(
          eq(holderEmailOtps.id, proof.id),
          eq(holderEmailOtps.userId, holder.id),
          isNull(holderEmailOtps.consumedAt),
          gt(holderEmailOtps.proofExpiresAt, now),
        ),
      )
      .returning({ id: holderEmailOtps.id });
    if (!consumedProof) {
      throw new CredentialLifecycleError("Email verification proof is no longer available.", 403);
    }

    const [claim] = await transaction
      .insert(credentialClaims)
      .values({
        certificateRowId: certificate.id,
        recipientId: certificate.recipientId,
        holderId: holder.id,
        status: "claimed",
        claimMethod: "institution_identification",
        claimedAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing({ target: credentialClaims.certificateRowId })
      .returning({ id: credentialClaims.id });
    if (!claim) {
      throw new CredentialLifecycleError(
        "This certificate already has a claim record.",
        409,
      );
    }

    await transaction
      .insert(credentialSharingSettings)
      .values({ claimId: claim.id })
      .onConflictDoNothing();
    await transaction.insert(certificateAuditLogs).values({
      actorId: holder.id,
      certificateRowId: certificate.id,
      action: "claim.completed",
      metadata: { claimId: claim.id },
    });

    return { certificateId: certificate.certificateId, status: "claimed" as const };
  });
}

export async function revokeClaimInvitations(
  clerkUserId: string,
  certificateId: string,
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  const [certificate] = await db
    .select({ id: certificates.id })
    .from(certificates)
    .where(
      and(
        eq(certificates.certificateId, certificateId),
        eq(certificates.issuerId, issuer.id),
      ),
    )
    .limit(1);
  if (!certificate) throw new CredentialLifecycleError("Credential not found.", 404);
  const [claim] = await db
    .select({ id: credentialClaims.id })
    .from(credentialClaims)
    .where(eq(credentialClaims.certificateRowId, certificate.id))
    .limit(1);
  if (!claim) throw new CredentialLifecycleError("Invitation not found.", 404);
  await db
    .update(credentialClaimTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(credentialClaimTokens.claimId, claim.id),
        isNull(credentialClaimTokens.revokedAt),
        isNull(credentialClaimTokens.usedAt),
      ),
    );
  await db.insert(certificateAuditLogs).values({
    actorId: issuer.id,
    certificateRowId: certificate.id,
    action: "claim.invitations_revoked",
  });
}

export async function getHolderStructuredCredential(
  clerkUserId: string,
  certificateId: string,
) {
  const holder = await getHolder(clerkUserId);
  const [result] = await db
    .select({
      credential: structuredCredentials.credentialJson,
      digest: structuredCredentials.credentialDigest,
      allowExport: credentialSharingSettings.allowStructuredExport,
    })
    .from(credentialClaims)
    .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
    .leftJoin(credentialSharingSettings, eq(credentialSharingSettings.claimId, credentialClaims.id))
    .innerJoin(structuredCredentials, eq(structuredCredentials.certificateRowId, certificates.id))
    .where(
      and(
        eq(certificates.certificateId, certificateId),
        eq(credentialClaims.holderId, holder.id),
        eq(credentialClaims.status, "claimed"),
      ),
    )
    .limit(1);
  if (!result) {
    throw new CredentialLifecycleError("Structured credential not found.", 404);
  }
  if (!result.allowExport) {
    throw new CredentialLifecycleError(
      "Structured credential export is disabled by the holder.",
      403,
    );
  }
  const valid = await verifySignedW3cCredential(
    result.credential,
    result.digest,
  );
  if (!valid) {
    throw new CredentialLifecycleError(
      "Structured credential integrity verification failed.",
      503,
    );
  }
  return result.credential;
}

export async function listImportJobs(clerkUserId: string) {
  const issuer = await getAccount(clerkUserId, "issuer");
  return db
    .select({
      id: bulkImportJobs.id,
      status: bulkImportJobs.status,
      totalDocuments: bulkImportJobs.totalDocuments,
      completedDocuments: bulkImportJobs.completedDocuments,
      failedDocuments: bulkImportJobs.failedDocuments,
      createdAt: bulkImportJobs.createdAt,
      updatedAt: bulkImportJobs.updatedAt,
    })
    .from(bulkImportJobs)
    .where(
      and(
        eq(bulkImportJobs.issuerId, issuer.id),
        or(
          eq(bulkImportJobs.status, "queued"),
          eq(bulkImportJobs.status, "processing"),
        ),
      ),
    )
    .orderBy(desc(bulkImportJobs.createdAt))
    .limit(20);
}

export async function enqueueImportJob(
  clerkUserId: string,
  idempotencyKey: string,
  rows: Record<string, string | null>[],
) {
  const issuer = await getAccount(clerkUserId, "issuer");
  if (!rows.length || rows.length > 500) {
    throw new CredentialLifecycleError("Import must contain between 1 and 500 rows.", 400);
  }
  return db.transaction(async (transaction) => {
    const [job] = await transaction
      .insert(bulkImportJobs)
      .values({
        issuerId: issuer.id,
        idempotencyKey,
        status: "queued",
        totalDocuments: rows.length,
      })
      .onConflictDoNothing()
      .returning();
    if (!job) {
      const [existing] = await transaction
        .select()
        .from(bulkImportJobs)
        .where(
          and(
            eq(bulkImportJobs.issuerId, issuer.id),
            eq(bulkImportJobs.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);
      if (!existing) throw new CredentialLifecycleError("Import job could not be created.", 500);
      return existing;
    }
    await transaction.insert(bulkImportDocuments).values(
      rows.map((input, index) => ({
        jobId: job.id,
        rowNumber: index + 1,
        input,
        status: "queued" as const,
      })),
    );
    return job;
  });
}

export async function getImportJob(clerkUserId: string, jobId: number) {
  const issuer = await getAccount(clerkUserId, "issuer");
  const [job] = await db
    .select()
    .from(bulkImportJobs)
    .where(and(eq(bulkImportJobs.id, jobId), eq(bulkImportJobs.issuerId, issuer.id)))
    .limit(1);
  if (!job) throw new CredentialLifecycleError("Import job not found.", 404);
  const documents = await db
    .select({
      id: bulkImportDocuments.id,
      rowNumber: bulkImportDocuments.rowNumber,
      status: bulkImportDocuments.status,
      error: bulkImportDocuments.error,
      certificateId: certificates.certificateId,
    })
    .from(bulkImportDocuments)
    .leftJoin(certificates, eq(bulkImportDocuments.certificateRowId, certificates.id))
    .where(eq(bulkImportDocuments.jobId, jobId))
    .orderBy(bulkImportDocuments.rowNumber);
  return { ...job, documents };
}

function importIssueInput(
  input: Record<string, string | null>,
): CertificateIssueInput & { recipientEmail: string | null; institutionReference: string | null } {
  const value = (key: string) => input[key]?.trim() ?? "";
  const studentName = value("studentName");
  const certificateType = value("certificateType").toLowerCase();
  const title = value("title");
  const course = value("course");
  const issueDate = value("issueDate");
  const expiryDate = value("expiryDate");
  const certificateNumber = value("certificateNumber");
  const grade = value("grade");
  const recipientEmail = value("recipientEmail").toLowerCase();
  const institutionReference = value("institutionReference");
  const templateIdValue = value("templateId");
  const templateVersionIdValue = value("templateVersionId");
  const templateValuesJson = value("templateValuesJson");
  const validTypes = [
    "degree",
    "diploma",
    "bonafide",
    "course",
    "internship",
    "training",
    "achievement",
    "custom",
  ];
  const validDate = (date: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  };
  if (!studentName || studentName.length > 255) throw new Error("Student name is required and must be at most 255 characters.");
  if (!validTypes.includes(certificateType)) throw new Error("Certificate type is invalid.");
  if (!title || title.length > 255) throw new Error("Title is required and must be at most 255 characters.");
  if (!course || course.length > 255) throw new Error("Course is required and must be at most 255 characters.");
  if (!validDate(issueDate)) throw new Error("Issue date must be a valid YYYY-MM-DD date.");
  if (expiryDate && (!validDate(expiryDate) || expiryDate < issueDate)) {
    throw new Error("Expiry date must be valid and cannot be before the issue date.");
  }
  if (certificateNumber.length > 100) throw new Error("Certificate number must be at most 100 characters.");
  if (grade.length > 50) throw new Error("Grade must be at most 50 characters.");
  if (recipientEmail && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) || recipientEmail.length > 320)) {
    throw new Error("Recipient email is invalid.");
  }
  if (institutionReference.length > 255) throw new Error("Institution reference must be at most 255 characters.");
  let templateValues: Record<string, string> | undefined;
  if (templateValuesJson) {
    let parsedValues: unknown;
    try {
      parsedValues = JSON.parse(templateValuesJson);
    } catch {
      throw new Error("Template values must be valid JSON.");
    }
    if (
      typeof parsedValues !== "object" ||
      parsedValues === null ||
      Array.isArray(parsedValues) ||
      Object.values(parsedValues).some((item) => typeof item !== "string")
    ) {
      throw new Error("Template values must be a JSON object containing text values.");
    }
    templateValues = parsedValues as Record<string, string>;
  }
  const parseTemplateId = (rawValue: string) => {
    if (!rawValue) return null;
    const parsedId = Number(rawValue);
    if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
      throw new Error("Template ID, version, and values are invalid.");
    }
    return parsedId;
  };
  const templateId = parseTemplateId(templateIdValue);
  const templateVersionId = parseTemplateId(templateVersionIdValue);
  if (Boolean(templateId) !== Boolean(templateVersionId) || (templateValuesJson && !templateId)) {
    throw new Error("Template ID, version, and values are invalid.");
  }
  return {
    studentName,
    certificateNumber: certificateNumber || null,
    certificateType,
    title,
    course,
    grade: grade || null,
    issueDate,
    expiryDate: expiryDate || null,
    recipientEmail: recipientEmail || null,
    institutionReference: institutionReference || null,
    templateId,
    templateVersionId,
    templateValues,
  };
}

async function findOrCreateBulkRecipient(
  issuerId: number,
  input: ReturnType<typeof importIssueInput>,
) {
  if (input.institutionReference) {
    const [existing] = await db
      .select()
      .from(recipientRecords)
      .where(
        and(
          eq(recipientRecords.issuerId, issuerId),
          eq(recipientRecords.institutionReference, input.institutionReference),
        ),
      )
      .limit(1);
    if (existing) {
      if (
        existing.recipientName.trim().toLowerCase() !== input.studentName.toLowerCase() ||
        (existing.email?.toLowerCase() ?? null) !== input.recipientEmail
      ) {
        throw new Error("Institution reference already belongs to a different recipient record.");
      }
      return existing.id;
    }
  }
  const [created] = await db
    .insert(recipientRecords)
    .values({
      issuerId,
      recipientName: input.studentName,
      institutionReference: input.institutionReference,
      email: input.recipientEmail,
      academicDetails: null,
    })
    .returning({ id: recipientRecords.id });
  if (!created) throw new Error("Recipient record could not be created.");
  return created.id;
}

async function refreshImportJob(jobId: number) {
  const [counts] = await db
    .select({
      issued: sql<number>`count(*) filter (where ${bulkImportDocuments.status} = 'issued')::int`,
      failed: sql<number>`count(*) filter (where ${bulkImportDocuments.status} = 'failed')::int`,
      remaining: sql<number>`count(*) filter (where ${bulkImportDocuments.status} in ('queued', 'validated', 'issuing'))::int`,
    })
    .from(bulkImportDocuments)
    .where(eq(bulkImportDocuments.jobId, jobId));
  if (!counts) return;
  const completedDocuments = counts.issued + counts.failed;
  const status =
    counts.remaining > 0
      ? "processing"
      : counts.failed > 0
        ? "completed_with_errors"
        : "completed";
  await db
    .update(bulkImportJobs)
    .set({
      status,
      completedDocuments,
      failedDocuments: counts.failed,
      updatedAt: new Date(),
    })
    .where(eq(bulkImportJobs.id, jobId));
}

// Process up to BATCH_SIZE documents per worker tick so large jobs complete
// much faster than one-at-a-time.
const WORKER_BATCH_SIZE = 5;

async function processSingleDocument(
  documentId: number,
  jobId: number,
  issuerId: number,
  issuerClerkId: string,
  input: Record<string, string | null>,
) {
  try {
    const [existing] = await db
      .select({ id: certificates.id, status: certificates.status })
      .from(certificates)
      .where(eq(certificates.bulkImportDocumentId, documentId))
      .limit(1);
    if (existing) {
      await db
        .update(bulkImportDocuments)
        .set({
          status: existing.status === "registration_failed" ? "failed" : "issued",
          certificateRowId: existing.id,
          error: existing.status === "registration_failed"
            ? "Blockchain registration failed. Retry this certificate from the Certificates page."
            : null,
          updatedAt: new Date(),
        })
        .where(eq(bulkImportDocuments.id, documentId));
    } else {
      const parsed = importIssueInput(input);
      const recipientId = await findOrCreateBulkRecipient(issuerId, parsed);
      const certificate = await issueCertificate(
        issuerClerkId,
        {
          ...parsed,
          recipientId,
          bulkImportDocumentId: documentId,
        },
        { waitForConfirmation: false },
      );
      await db
        .update(bulkImportDocuments)
        .set({
          status: certificate.status === "registration_failed" ? "failed" : "issued",
          certificateRowId: certificate.id,
          error: certificate.status === "registration_failed"
            ? "Blockchain registration failed. Retry this certificate from the Certificates page."
            : null,
          updatedAt: new Date(),
        })
        .where(eq(bulkImportDocuments.id, documentId));
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Certificate issuance failed.";
    await db
      .update(bulkImportDocuments)
      .set({ status: "failed", error: message.slice(0, 1000), updatedAt: new Date() })
      .where(eq(bulkImportDocuments.id, documentId));
    console.error("Bulk import document failed:", {
      jobId,
      documentId,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }
  await refreshImportJob(jobId);
}

export async function processBulkImportOnce() {
  const now = new Date();

  // Recover stale "issuing" documents (worker crashed mid-flight).
  const stale = await db
    .select({ id: bulkImportDocuments.id, jobId: bulkImportDocuments.jobId })
    .from(bulkImportDocuments)
    .where(
      and(
        eq(bulkImportDocuments.status, "issuing"),
        lt(bulkImportDocuments.updatedAt, new Date(now.getTime() - 15 * 60_000)),
      ),
    )
    .limit(20);
  for (const document of stale) {
    const [alreadyIssued] = await db
      .select({ id: certificates.id, status: certificates.status })
      .from(certificates)
      .where(eq(certificates.bulkImportDocumentId, document.id))
      .limit(1);
    await db
      .update(bulkImportDocuments)
      .set(
        alreadyIssued
          ? {
              status: alreadyIssued.status === "registration_failed" ? "failed" : "issued",
              certificateRowId: alreadyIssued.id,
              error: alreadyIssued.status === "registration_failed"
                ? "Blockchain registration failed. Retry this certificate from the Certificates page."
                : null,
              updatedAt: now,
            }
          : { status: "queued", updatedAt: now },
      )
      .where(eq(bulkImportDocuments.id, document.id));
    await refreshImportJob(document.jobId);
  }

  // Claim up to WORKER_BATCH_SIZE queued documents atomically.
  const claimed = await db.transaction(async (transaction) => {
    const rows = await transaction
      .select({
        document: bulkImportDocuments,
        job: bulkImportJobs,
        issuerClerkId: users.clerkId,
      })
      .from(bulkImportDocuments)
      .innerJoin(bulkImportJobs, eq(bulkImportDocuments.jobId, bulkImportJobs.id))
      .innerJoin(users, eq(bulkImportJobs.issuerId, users.id))
      .where(
        and(
          eq(bulkImportDocuments.status, "queued"),
          or(
            eq(bulkImportJobs.status, "queued"),
            eq(bulkImportJobs.status, "processing"),
          ),
        ),
      )
      .orderBy(bulkImportDocuments.createdAt)
      .limit(WORKER_BATCH_SIZE)
      .for("update", { skipLocked: true });
    if (!rows.length) return [];
    const ids = rows.map((r) => r.document.id);
    await transaction
      .update(bulkImportDocuments)
      .set({ status: "issuing", error: null, updatedAt: now })
      .where(sql`${bulkImportDocuments.id} = any(${sql.raw(`ARRAY[${ids.join(",")}]::int[]`)})`);
    // Mark all affected jobs as processing.
    const jobIds = [...new Set(rows.map((r) => r.job.id))];
    await transaction
      .update(bulkImportJobs)
      .set({ status: "processing", updatedAt: now })
      .where(sql`${bulkImportJobs.id} = any(${sql.raw(`ARRAY[${jobIds.join(",")}]::int[]`)})`);
    return rows;
  });

  if (!claimed.length) return false;

  // Issue all claimed documents concurrently.
  await Promise.all(
    claimed.map((row) =>
      processSingleDocument(
        row.document.id,
        row.job.id,
        row.job.issuerId,
        row.issuerClerkId,
        row.document.input,
      ),
    ),
  );

  return true;
}

export function startBulkImportWorker() {
  if (!process.env.DATABASE_URL?.trim()) {
    console.warn("Bulk import processing is disabled until DATABASE_URL is configured.");
    return;
  }
  let processing = false;
  const timer = setInterval(() => {
    if (processing) return;
    processing = true;
    void processBulkImportOnce()
      .catch((error: unknown) => {
        console.error("Bulk import worker failed:", { ...workerErrorDetails(error) });
      })
      .finally(() => { processing = false; });
  }, 2_000);
  timer.unref();
}

export async function getClaimDeliveryToken(
  claimId: number,
  email: string,
) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
  await db.insert(credentialClaimTokens).values({
    claimId,
    tokenHash: hashToken(token),
    recipientEmail: email.toLowerCase(),
    expiresAt,
  });
  return { token, expiresAt };
}

export async function sendInvitationEmail(
  email: string,
  url: string,
  claimCode: string,
  title: string,
  institutionName: string,
) {
  const endpoint = process.env.EMAIL_API_URL?.trim();
  const apiKey = process.env.EMAIL_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!endpoint || !apiKey || !from) {
    throw new Error("Invitation email delivery is not configured.");
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: `Claim your credential from ${institutionName}`,
      text: `Your credential "${title}" from ${institutionName} is ready to claim.\n\nOption 1: Sign in or create a CertifyVault account, then open this secure invitation link:\n${url}\n\nOption 2: On the Claim Certificate page, enter this one-time claim code:\n${claimCode}\n\nThe link and code expire in 72 hours and either can be used once. If you did not expect this message, you can ignore it.`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(`Email delivery provider returned HTTP ${response.status}.`);
  }
}

export async function processInvitationOutboxOnce() {
  const now = new Date();
  await db
    .update(invitationOutbox)
    .set({ status: "retry", updatedAt: now })
    .where(
      and(
        eq(invitationOutbox.status, "sending"),
        lt(invitationOutbox.updatedAt, new Date(now.getTime() - 5 * 60_000)),
      ),
    );

  const queued = await db.transaction(async (transaction) => {
    const [item] = await transaction
      .select()
      .from(invitationOutbox)
      .where(
        and(
          or(
            eq(invitationOutbox.status, "queued"),
            eq(invitationOutbox.status, "retry"),
          ),
          lt(invitationOutbox.nextAttemptAt, now),
        ),
      )
      .orderBy(invitationOutbox.createdAt)
      .limit(1)
      .for("update", { skipLocked: true });
    if (!item) return null;
    await transaction
      .update(invitationOutbox)
      .set({
        status: "sending",
        attempts: item.attempts + 1,
        updatedAt: now,
      })
      .where(eq(invitationOutbox.id, item.id));
    return { ...item, attempts: item.attempts + 1 };
  });
  if (!queued) return false;

  let tokenId: number | null = null;
  try {
    const [details] = await db
      .select({
        certificateRowId: certificates.id,
        issuerId: certificates.issuerId,
        certificateId: certificates.certificateId,
        title: certificates.title,
        institutionName: users.institutionName,
        claimStatus: credentialClaims.status,
      })
      .from(credentialClaims)
      .innerJoin(certificates, eq(credentialClaims.certificateRowId, certificates.id))
      .innerJoin(users, eq(certificates.issuerId, users.id))
      .where(eq(credentialClaims.id, queued.claimId))
      .limit(1);
    if (!details) throw new Error("Invitation credential is unavailable.");
    if (details.claimStatus !== "requested") {
      await db
        .update(invitationOutbox)
        .set({
          status: "failed",
          lastError: "Claim is no longer available.",
          updatedAt: new Date(),
        })
        .where(eq(invitationOutbox.id, queued.id));
      return true;
    }

    const deliveryToken = randomBytes(32).toString("base64url");
    const claimCode = createClaimCode();
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
    await db
      .update(credentialClaimTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(credentialClaimTokens.claimId, queued.claimId),
          isNull(credentialClaimTokens.usedAt),
          isNull(credentialClaimTokens.revokedAt),
        ),
      );
    const [storedToken] = await db
      .insert(credentialClaimTokens)
      .values({
        claimId: queued.claimId,
        tokenHash: hashToken(deliveryToken),
        claimCodeHash: hashToken(normalizeClaimCode(claimCode)),
        recipientEmail: queued.recipientEmail,
        expiresAt,
      })
      .returning({ id: credentialClaimTokens.id });
    if (!storedToken) throw new Error("Invitation token could not be stored.");
    tokenId = storedToken.id;

    const base =
      process.env.PUBLIC_CREDENTIAL_URL?.trim() ??
      process.env.FRONTEND_URL?.split(",")[0]?.trim() ??
      "http://localhost:5173";
    const invitationUrl = new URL("/claim-invitation", base);
    invitationUrl.searchParams.set("claimId", String(queued.claimId));
    invitationUrl.searchParams.set("token", deliveryToken);
    await sendInvitationEmail(
      queued.recipientEmail,
      invitationUrl.toString(),
      claimCode,
      details.title,
      details.institutionName ?? "your institution",
    );
    await db
      .update(invitationOutbox)
      .set({ status: "sent", lastError: null, updatedAt: new Date() })
      .where(eq(invitationOutbox.id, queued.id));
    await db.insert(certificateAuditLogs).values({
      actorId: details.issuerId,
      certificateRowId: details.certificateRowId,
      action: "claim.invitation_sent",
      metadata: { outboxId: queued.id },
    });
  } catch (error) {
    if (tokenId) {
      await db
        .update(credentialClaimTokens)
        .set({ revokedAt: new Date() })
        .where(eq(credentialClaimTokens.id, tokenId));
    }
    const failedPermanently = queued.attempts >= 5;
    await db
      .update(invitationOutbox)
      .set({
        status: failedPermanently ? "failed" : "retry",
        nextAttemptAt: new Date(Date.now() + Math.min(60, 2 ** queued.attempts) * 60_000),
        lastError: error instanceof Error ? error.message.slice(0, 500) : "Delivery failed.",
        updatedAt: new Date(),
      })
      .where(eq(invitationOutbox.id, queued.id));
    console.error("Claim invitation delivery failed:", {
      outboxId: queued.id,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }
  return true;
}

export function startInvitationOutboxWorker() {
  if (
    !process.env.EMAIL_API_URL?.trim() ||
    !process.env.EMAIL_API_KEY?.trim() ||
    !process.env.EMAIL_FROM?.trim()
  ) {
    console.warn("Claim invitation delivery is disabled until EMAIL_API_URL, EMAIL_API_KEY, and EMAIL_FROM are configured.");
    return;
  }
  const timer = setInterval(() => {
    void processInvitationOutboxOnce().catch((error: unknown) => {
      console.error("Claim invitation worker failed:", {
        ...workerErrorDetails(error),
      });
    });
  }, 15_000);
  timer.unref();
}
