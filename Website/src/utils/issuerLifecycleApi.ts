const apiBaseUrl = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

export interface IssuerRecipient {
  id: number;
  recipientName: string;
  institutionReference: string | null;
  email: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
}

export type InvitationLifecycleStatus =
  | "not_invited"
  | "pending"
  | "invitation_sent"
  | "claimed"
  | "expired"
  | "failed"
  | "revoked";

export type InvitationDeliveryStatus =
  | "queued"
  | "sending"
  | "sent"
  | "retry"
  | "failed";

export interface InvitationDeliverySummary {
  id: number;
  status: InvitationDeliveryStatus;
  attempts: number;
  queuedAt: string;
  latestAttemptAt: string;
  nextAttemptAt: string;
}

export interface InvitationHistoryEntry {
  id: number;
  outboxId: number | null;
  action: "queued" | "resent" | "sent" | "revoked" | "claimed";
  at: string;
  deliveryStatus: InvitationDeliveryStatus | null;
  attempts: number | null;
}

export interface ClaimInvitationSummary {
  status: InvitationLifecycleStatus;
  resendCount: number;
  firstInvitationAt: string | null;
  lastSentAt: string | null;
  expiresAt: string | null;
  latestDelivery: InvitationDeliverySummary | null;
}

export interface ClaimInvitationDetails extends ClaimInvitationSummary {
  claimStatus: string | null;
  claimMethod: string | null;
  claimedAt: string | null;
  deliveryStatus: InvitationDeliveryStatus | null;
  history: InvitationHistoryEntry[];
}

export interface BulkInvitationCounts {
  eligible: number;
  notInvited: number;
  invited: number;
  pending: number;
  claimed: number;
  expired: number;
  failed: number;
  revoked: number;
  notEligibleWithoutEmail: number;
  notIssued: number;
}

export interface PendingInvitationDeliveryCounts {
  queued: number;
  sending: number;
  retry: number;
}

export interface RecipientCertificate {
  id: number;
  certificateId: string;
  certificateNumber: string | null;
  title: string;
  certificateType: string;
  course: string;
  issueDate: string | null;
  status: string;
  issuedAt: string | null;
}

export interface IssuerCertificateRecipient {
  id: number;
  certificateId: string;
  certificateNumber: string | null;
  studentName: string;
  title: string;
  course: string;
  status: string;
  issuedAt: string | null;
  recipientId: number | null;
  recipientName: string | null;
  email: string | null;
  emailVerifiedAt: string | null;
  institutionReference: string | null;
  invitation: ClaimInvitationSummary;
}

export interface IssuerBulkCertificate extends IssuerCertificateRecipient {
  jobId: number;
  jobCreatedAt: string;
  jobStatus: string;
}

export interface BulkAttestationResult {
  attestedRecipients: number;
  queuedInvitations: number;
  alreadyClaimed: number;
  invitationAlreadyHandled: number;
  alreadyPending: number;
  alreadyInvited: number;
  alreadyRevoked: number;
  skippedWithoutEmail: number;
  skippedNotIssued: number;
  invitationCounts: BulkInvitationCounts;
  pendingByDeliveryStatus: PendingInvitationDeliveryCounts;
}

export interface QueueInvitationResult {
  claimId: number;
  outcome: "queued" | "already_pending";
  deliveryStatus: InvitationDeliveryStatus;
  invitationStatus: "pending";
  resendCount: number;
}

const invitationStatuses: InvitationLifecycleStatus[] = [
  "not_invited",
  "pending",
  "invitation_sent",
  "claimed",
  "expired",
  "failed",
  "revoked",
];
const deliveryStatuses: InvitationDeliveryStatus[] = [
  "queued",
  "sending",
  "sent",
  "retry",
  "failed",
];

function hasNumericProperties<K extends string>(
  value: object,
  keys: readonly K[],
): value is Record<K, number> {
  return keys.every(
    (key) => key in value && typeof (value as Record<string, unknown>)[key] === "number",
  );
}

function parseInvitationSummary(item: unknown): ClaimInvitationSummary {
  if (
    typeof item !== "object" || item === null ||
    !("status" in item) || typeof item.status !== "string" ||
    !invitationStatuses.includes(item.status as InvitationLifecycleStatus) ||
    !("resendCount" in item) || typeof item.resendCount !== "number" ||
    !("firstInvitationAt" in item) ||
    !(typeof item.firstInvitationAt === "string" || item.firstInvitationAt === null) ||
    !("lastSentAt" in item) ||
    !(typeof item.lastSentAt === "string" || item.lastSentAt === null) ||
    !("expiresAt" in item) ||
    !(typeof item.expiresAt === "string" || item.expiresAt === null) ||
    !("latestDelivery" in item)
  ) {
    throw new Error("The issuer service returned invalid invitation details.");
  }
  let latestDelivery: InvitationDeliverySummary | null = null;
  if (item.latestDelivery !== null) {
    const delivery = item.latestDelivery;
    if (
      typeof delivery !== "object" || delivery === null ||
      !("id" in delivery) || typeof delivery.id !== "number" ||
      !("status" in delivery) || typeof delivery.status !== "string" ||
      !deliveryStatuses.includes(delivery.status as InvitationDeliveryStatus) ||
      !("attempts" in delivery) || typeof delivery.attempts !== "number" ||
      !("queuedAt" in delivery) || typeof delivery.queuedAt !== "string" ||
      !("latestAttemptAt" in delivery) || typeof delivery.latestAttemptAt !== "string" ||
      !("nextAttemptAt" in delivery) || typeof delivery.nextAttemptAt !== "string"
    ) {
      throw new Error("The issuer service returned invalid invitation delivery details.");
    }
    latestDelivery = {
      id: delivery.id,
      status: delivery.status as InvitationDeliveryStatus,
      attempts: delivery.attempts,
      queuedAt: delivery.queuedAt,
      latestAttemptAt: delivery.latestAttemptAt,
      nextAttemptAt: delivery.nextAttemptAt,
    };
  }
  return {
    status: item.status as InvitationLifecycleStatus,
    resendCount: item.resendCount,
    firstInvitationAt: item.firstInvitationAt,
    lastSentAt: item.lastSentAt,
    expiresAt: item.expiresAt,
    latestDelivery,
  };
}

function parseInvitationHistory(item: unknown): InvitationHistoryEntry {
  if (
    typeof item !== "object" || item === null ||
    !("id" in item) || typeof item.id !== "number" ||
    !("outboxId" in item) || !(typeof item.outboxId === "number" || item.outboxId === null) ||
    !("action" in item) || typeof item.action !== "string" ||
    !["queued", "resent", "sent", "revoked", "claimed"].includes(item.action) ||
    !("at" in item) || typeof item.at !== "string" ||
    !("deliveryStatus" in item) ||
    !(typeof item.deliveryStatus === "string" || item.deliveryStatus === null) ||
    (typeof item.deliveryStatus === "string" &&
      !deliveryStatuses.includes(item.deliveryStatus as InvitationDeliveryStatus)) ||
    !("attempts" in item) || !(typeof item.attempts === "number" || item.attempts === null)
  ) {
    throw new Error("The issuer service returned invalid invitation history.");
  }
  return {
    id: item.id,
    outboxId: item.outboxId,
    action: item.action as InvitationHistoryEntry["action"],
    at: item.at,
    deliveryStatus: item.deliveryStatus as InvitationDeliveryStatus | null,
    attempts: item.attempts,
  };
}

function parseInvitationCounts(item: unknown): BulkInvitationCounts {
  const keys = [
    "eligible",
    "notInvited",
    "invited",
    "pending",
    "claimed",
    "expired",
    "failed",
    "revoked",
    "notEligibleWithoutEmail",
    "notIssued",
  ] as const;
  if (typeof item !== "object" || item === null || !hasNumericProperties(item, keys)) {
    throw new Error("The issuer service returned invalid invitation counts.");
  }
  return {
    eligible: item.eligible,
    notInvited: item.notInvited,
    invited: item.invited,
    pending: item.pending,
    claimed: item.claimed,
    expired: item.expired,
    failed: item.failed,
    revoked: item.revoked,
    notEligibleWithoutEmail: item.notEligibleWithoutEmail,
    notIssued: item.notIssued,
  };
}

export const CLAIM_PROOF_TYPE_LABELS: Record<string, string> = {
  student_id: "College / Student ID card",
  government_id: "Government photo ID",
  physical_marksheet: "Physical marksheet / certificate copy",
  admission_receipt: "Admission / fee receipt",
  bonafide_letter: "Bonafide / institution letter",
  other: "Other supporting document",
};

export interface IssuerClaimEvidenceFile {
  id: number;
  proofType: string;
  fileName: string;
  mimeType: string;
  size: number;
  note: string | null;
  createdAt: string;
}

export interface IssuerClaimRequest {
  id: number;
  certificateId: string;
  studentName: string;
  title: string;
  course: string | null;
  issueDate: string | null;
  status: string;
  claimMethod: string;
  evidenceCategory: string | null;
  decisionReason: string | null;
  reviewedAt: string | null;
  createdAt: string;
  requesterName: string | null;
  requesterEmail: string | null;
  recordEmail: string | null;
  evidenceFiles: IssuerClaimEvidenceFile[];
}

async function request(path: string, token: string, options: RequestInit = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof result === "object" && result !== null && "message" in result && typeof result.message === "string"
        ? result.message
        : "The issuer service could not complete this request.";
    throw new Error(message);
  }
  if (
    typeof result !== "object" ||
    result === null ||
    !("data" in result) ||
    typeof result.data !== "object" ||
    result.data === null
  ) {
    throw new Error("The issuer service returned an invalid response.");
  }
  return result.data;
}

export async function listIssuerRecipients(token: string, search?: string): Promise<IssuerRecipient[]> {
  const path = search?.trim()
    ? `/issuer/recipients?search=${encodeURIComponent(search.trim())}`
    : "/issuer/recipients";
  const result = await request(path, token);
  if (!("recipients" in result) || !Array.isArray(result.recipients)) {
    throw new Error("The issuer service returned an invalid recipient list.");
  }
  return result.recipients.map((item: unknown) => {
    if (
      typeof item !== "object" ||
      item === null ||
      !("id" in item) ||
      typeof item.id !== "number" ||
      !("recipientName" in item) ||
      typeof item.recipientName !== "string" ||
      !("institutionReference" in item) ||
      !(typeof item.institutionReference === "string" || item.institutionReference === null) ||
      !("email" in item) ||
      !(typeof item.email === "string" || item.email === null) ||
      !("emailVerifiedAt" in item) ||
      !(typeof item.emailVerifiedAt === "string" || item.emailVerifiedAt === null) ||
      !("createdAt" in item) ||
      typeof item.createdAt !== "string"
    ) {
      throw new Error("The issuer service returned an invalid recipient record.");
    }
    return {
      id: item.id,
      recipientName: item.recipientName,
      institutionReference: item.institutionReference,
      email: item.email,
      emailVerifiedAt: item.emailVerifiedAt,
      createdAt: item.createdAt,
    };
  });
}

export async function createIssuerRecipientRecord(
  token: string,
  input: { recipientName: string; email: string | null; institutionReference: string | null },
) {
  await request("/issuer/recipients", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function verifyIssuerRecipientRecord(
  token: string,
  recipientId: number,
  evidence: string,
) {
  await request(`/issuer/recipients/${recipientId}/verify-contact`, token, {
    method: "POST",
    body: JSON.stringify({ confirmation: true, evidence }),
  });
}

function parseIssuerCertificateRecipient(item: unknown): IssuerCertificateRecipient {
  if (
    typeof item !== "object" || item === null ||
    !("id" in item) || typeof item.id !== "number" ||
    !("certificateId" in item) || typeof item.certificateId !== "string" ||
    !("studentName" in item) || typeof item.studentName !== "string" ||
    !("title" in item) || typeof item.title !== "string" ||
    !("course" in item) || typeof item.course !== "string" ||
    !("status" in item) || typeof item.status !== "string" ||
    !("recipientId" in item) || !(typeof item.recipientId === "number" || item.recipientId === null) ||
    !("recipientName" in item) || !(typeof item.recipientName === "string" || item.recipientName === null) ||
    !("email" in item) || !(typeof item.email === "string" || item.email === null) ||
    !("emailVerifiedAt" in item) || !(typeof item.emailVerifiedAt === "string" || item.emailVerifiedAt === null) ||
    !("institutionReference" in item) || !(typeof item.institutionReference === "string" || item.institutionReference === null) ||
    !("invitation" in item)
  ) {
    throw new Error("The issuer service returned an invalid certificate recipient.");
  }
  const invitation = parseInvitationSummary(item.invitation);
  const nullableString = (key: string) => {
    const value = (item as Record<string, unknown>)[key];
    return typeof value === "string" ? value : null;
  };
  return {
    id: item.id,
    certificateId: item.certificateId,
    certificateNumber: nullableString("certificateNumber"),
    studentName: item.studentName,
    title: item.title,
    course: item.course,
    status: item.status,
    issuedAt: nullableString("issuedAt"),
    recipientId: item.recipientId,
    recipientName: item.recipientName,
    email: item.email,
    emailVerifiedAt: item.emailVerifiedAt,
    institutionReference: nullableString("institutionReference"),
    invitation,
  };
}

export async function listIssuerRecipientCertificateGroups(token: string) {
  const result = await request("/issuer/recipient-certificates", token);
  if (
    !("individualCertificates" in result) ||
    !Array.isArray(result.individualCertificates) ||
    !("bulkCertificates" in result) ||
    !Array.isArray(result.bulkCertificates)
  ) {
    throw new Error("The issuer service returned invalid certificate groups.");
  }
  const bulkCertificates = result.bulkCertificates.map((item: unknown) => {
    const certificate = parseIssuerCertificateRecipient(item);
    if (
      typeof item !== "object" || item === null ||
      !("jobId" in item) || typeof item.jobId !== "number" ||
      !("jobCreatedAt" in item) || typeof item.jobCreatedAt !== "string" ||
      !("jobStatus" in item) || typeof item.jobStatus !== "string"
    ) {
      throw new Error("The issuer service returned an invalid bulk import group.");
    }
    return {
      ...certificate,
      jobId: item.jobId,
      jobCreatedAt: item.jobCreatedAt,
      jobStatus: item.jobStatus,
    };
  });
  return {
    individualCertificates: result.individualCertificates.map(parseIssuerCertificateRecipient),
    bulkCertificates,
  };
}

export async function attestAndInviteBulkImport(
  token: string,
  jobId: number,
  evidence: string,
): Promise<BulkAttestationResult> {
  const result = await request(`/issuer/import-jobs/${jobId}/attest-and-invite`, token, {
    method: "POST",
    body: JSON.stringify({ confirmation: true, evidence }),
  });
  const counts = [
    "attestedRecipients",
    "queuedInvitations",
    "alreadyClaimed",
    "invitationAlreadyHandled",
    "alreadyPending",
    "alreadyInvited",
    "alreadyRevoked",
    "skippedWithoutEmail",
    "skippedNotIssued",
  ] as const;
  if (!hasNumericProperties(result, counts)) {
    throw new Error("The issuer service returned invalid bulk attestation results.");
  }
  if (
    !("invitationCounts" in result) ||
    !("pendingByDeliveryStatus" in result) ||
    typeof result.pendingByDeliveryStatus !== "object" ||
    result.pendingByDeliveryStatus === null ||
    !hasNumericProperties(result.pendingByDeliveryStatus, ["queued", "sending", "retry"])
  ) {
    throw new Error("The issuer service returned invalid bulk invitation statistics.");
  }
  return {
    attestedRecipients: result.attestedRecipients,
    queuedInvitations: result.queuedInvitations,
    alreadyClaimed: result.alreadyClaimed,
    invitationAlreadyHandled: result.invitationAlreadyHandled,
    alreadyPending: result.alreadyPending,
    alreadyInvited: result.alreadyInvited,
    alreadyRevoked: result.alreadyRevoked,
    skippedWithoutEmail: result.skippedWithoutEmail,
    skippedNotIssued: result.skippedNotIssued,
    invitationCounts: parseInvitationCounts(result.invitationCounts),
    pendingByDeliveryStatus: {
      queued: result.pendingByDeliveryStatus.queued,
      sending: result.pendingByDeliveryStatus.sending,
      retry: result.pendingByDeliveryStatus.retry,
    },
  };
}

export async function getIssuerClaimInvitationStatus(
  token: string,
  certificateId: string,
): Promise<ClaimInvitationDetails> {
  const result = await request(
    `/issuer/credentials/${encodeURIComponent(certificateId)}/invitations`,
    token,
  );
  if (!("status" in result) || typeof result.status !== "object" || result.status === null) {
    throw new Error("The issuer service returned invalid invitation status.");
  }
  const details = result.status;
  if (
    !("invitationStatus" in details) ||
    typeof details.invitationStatus !== "string" ||
    !invitationStatuses.includes(details.invitationStatus as InvitationLifecycleStatus) ||
    !("claimStatus" in details) ||
    !(typeof details.claimStatus === "string" || details.claimStatus === null) ||
    !("claimMethod" in details) ||
    !(typeof details.claimMethod === "string" || details.claimMethod === null) ||
    !("claimedAt" in details) ||
    !(typeof details.claimedAt === "string" || details.claimedAt === null) ||
    !("deliveryStatus" in details) ||
    !(typeof details.deliveryStatus === "string" || details.deliveryStatus === null) ||
    (typeof details.deliveryStatus === "string" &&
      !deliveryStatuses.includes(details.deliveryStatus as InvitationDeliveryStatus)) ||
    !("history" in details) || !Array.isArray(details.history)
  ) {
    throw new Error("The issuer service returned invalid invitation history.");
  }
  const summary = parseInvitationSummary({
    ...details,
    status: details.invitationStatus,
  });
  return {
    ...summary,
    claimStatus: details.claimStatus,
    claimMethod: details.claimMethod,
    claimedAt: details.claimedAt,
    deliveryStatus: details.deliveryStatus as InvitationDeliveryStatus | null,
    history: details.history.map(parseInvitationHistory),
  };
}

export async function queueIssuerClaimInvitation(
  token: string,
  certificateId: string,
  intent?: "send" | "resend",
): Promise<QueueInvitationResult> {
  const result = await request(`/issuer/credentials/${encodeURIComponent(certificateId)}/invitations`, token, {
    method: "POST",
    body: intent ? JSON.stringify({ intent }) : undefined,
  });
  if (
    !("claimId" in result) || typeof result.claimId !== "number" ||
    !("outcome" in result) || !["queued", "already_pending"].includes(String(result.outcome)) ||
    !("deliveryStatus" in result) || typeof result.deliveryStatus !== "string" ||
    !deliveryStatuses.includes(result.deliveryStatus as InvitationDeliveryStatus) ||
    !("invitationStatus" in result) || result.invitationStatus !== "pending" ||
    !("resendCount" in result) || typeof result.resendCount !== "number"
  ) {
    throw new Error("The issuer service returned invalid invitation queue details.");
  }
  return {
    claimId: result.claimId,
    outcome: result.outcome as QueueInvitationResult["outcome"],
    deliveryStatus: result.deliveryStatus as InvitationDeliveryStatus,
    invitationStatus: "pending",
    resendCount: result.resendCount,
  };
}

export async function listIssuerClaims(token: string): Promise<IssuerClaimRequest[]> {
  const result = await request("/issuer/claim-requests", token);
  if (!("claims" in result) || !Array.isArray(result.claims)) {
    throw new Error("The issuer service returned an invalid claim list.");
  }
  return result.claims.map((claim: unknown) => {
    if (
      typeof claim !== "object" ||
      claim === null ||
      !("id" in claim) ||
      typeof claim.id !== "number" ||
      !("certificateId" in claim) ||
      typeof claim.certificateId !== "string" ||
      !("studentName" in claim) ||
      typeof claim.studentName !== "string" ||
      !("title" in claim) ||
      typeof claim.title !== "string" ||
      !("status" in claim) ||
      typeof claim.status !== "string" ||
      !("claimMethod" in claim) ||
      typeof claim.claimMethod !== "string" ||
      !("evidenceCategory" in claim) ||
      !(typeof claim.evidenceCategory === "string" || claim.evidenceCategory === null) ||
      !("decisionReason" in claim) ||
      !(typeof claim.decisionReason === "string" || claim.decisionReason === null) ||
      !("createdAt" in claim) ||
      typeof claim.createdAt !== "string"
    ) {
      throw new Error("The issuer service returned an invalid claim request.");
    }
    const record = claim as Record<string, unknown>;
    const nullableString = (key: string) => {
      const value = record[key];
      return typeof value === "string" ? value : null;
    };
    const rawFiles = Array.isArray(record.evidenceFiles) ? record.evidenceFiles : [];
    const evidenceFiles: IssuerClaimEvidenceFile[] = rawFiles
      .filter((file): file is Record<string, unknown> => typeof file === "object" && file !== null)
      .map((file) => ({
        id: typeof file.id === "number" ? file.id : 0,
        proofType: typeof file.proofType === "string" ? file.proofType : "other",
        fileName: typeof file.fileName === "string" ? file.fileName : "supporting-proof",
        mimeType: typeof file.mimeType === "string" ? file.mimeType : "application/octet-stream",
        size: typeof file.size === "number" ? file.size : 0,
        note: typeof file.note === "string" ? file.note : null,
        createdAt: typeof file.createdAt === "string" ? file.createdAt : "",
      }))
      .filter((file) => file.id > 0);
    return {
      id: claim.id,
      certificateId: claim.certificateId,
      studentName: claim.studentName,
      title: claim.title,
      course: nullableString("course"),
      issueDate: nullableString("issueDate"),
      status: claim.status,
      claimMethod: claim.claimMethod,
      evidenceCategory: claim.evidenceCategory,
      decisionReason: claim.decisionReason,
      reviewedAt: nullableString("reviewedAt"),
      createdAt: claim.createdAt,
      requesterName: nullableString("requesterName"),
      requesterEmail: nullableString("requesterEmail"),
      recordEmail: nullableString("recordEmail"),
      evidenceFiles,
    };
  });
}

export async function fetchIssuerClaimEvidence(
  token: string,
  claimId: number,
  fileId: number,
): Promise<Blob> {
  const response = await fetch(
    `${apiBaseUrl}/issuer/claim-requests/${encodeURIComponent(String(claimId))}/evidence/${encodeURIComponent(String(fileId))}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message =
      typeof body === "object" && body !== null && "message" in body && typeof body.message === "string"
        ? body.message
        : "Supporting proof could not be loaded.";
    throw new Error(message);
  }
  return response.blob();
}

export async function decideIssuerClaim(
  token: string,
  claimId: number,
  decision: "approve" | "reject",
  reason: string,
) {
  await request(`/issuer/claim-requests/${claimId}/decision`, token, {
    method: "POST",
    body: JSON.stringify({ decision, reason }),
  });
}

export async function listRecipientCertificates(
  token: string,
  recipientId: number,
): Promise<RecipientCertificate[]> {
  const result = await request(`/issuer/recipients/${recipientId}/certificates`, token);
  if (!("certificates" in result) || !Array.isArray(result.certificates)) {
    throw new Error("The issuer service returned an invalid certificate list.");
  }
  return result.certificates.map((item: unknown) => {
    if (
      typeof item !== "object" || item === null ||
      !("id" in item) || typeof item.id !== "number" ||
      !("certificateId" in item) || typeof item.certificateId !== "string" ||
      !("title" in item) || typeof item.title !== "string" ||
      !("certificateType" in item) || typeof item.certificateType !== "string" ||
      !("course" in item) || typeof item.course !== "string" ||
      !("status" in item) || typeof item.status !== "string"
    ) {
      throw new Error("The issuer service returned an invalid certificate record.");
    }
    const ns = (key: string) => {
      const v = (item as Record<string, unknown>)[key];
      return typeof v === "string" ? v : null;
    };
    return {
      id: item.id,
      certificateId: item.certificateId,
      certificateNumber: ns("certificateNumber"),
      title: item.title,
      certificateType: item.certificateType,
      course: item.course,
      issueDate: ns("issueDate"),
      status: item.status,
      issuedAt: ns("issuedAt"),
    };
  });
}
