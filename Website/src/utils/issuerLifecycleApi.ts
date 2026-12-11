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
  skippedWithoutEmail: number;
  skippedNotIssued: number;
}

function hasNumericProperties<K extends string>(
  value: object,
  keys: readonly K[],
): value is Record<K, number> {
  return keys.every(
    (key) => key in value && typeof (value as Record<string, unknown>)[key] === "number",
  );
}

export interface IssuerClaimRequest {
  id: number;
  certificateId: string;
  studentName: string;
  title: string;
  status: string;
  claimMethod: string;
  evidenceCategory: string | null;
  decisionReason: string | null;
  createdAt: string;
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
    !("institutionReference" in item) || !(typeof item.institutionReference === "string" || item.institutionReference === null)
  ) {
    throw new Error("The issuer service returned an invalid certificate recipient.");
  }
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
    "skippedWithoutEmail",
    "skippedNotIssued",
  ] as const;
  if (!hasNumericProperties(result, counts)) {
    throw new Error("The issuer service returned invalid bulk attestation results.");
  }
  return {
    attestedRecipients: result.attestedRecipients,
    queuedInvitations: result.queuedInvitations,
    alreadyClaimed: result.alreadyClaimed,
    invitationAlreadyHandled: result.invitationAlreadyHandled,
    skippedWithoutEmail: result.skippedWithoutEmail,
    skippedNotIssued: result.skippedNotIssued,
  };
}

export async function queueIssuerClaimInvitation(
  token: string,
  certificateId: string,
) {
  await request(`/issuer/credentials/${encodeURIComponent(certificateId)}/invitations`, token, {
    method: "POST",
  });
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
    return {
      id: claim.id,
      certificateId: claim.certificateId,
      studentName: claim.studentName,
      title: claim.title,
      status: claim.status,
      claimMethod: claim.claimMethod,
      evidenceCategory: claim.evidenceCategory,
      decisionReason: claim.decisionReason,
      createdAt: claim.createdAt,
    };
  });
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
