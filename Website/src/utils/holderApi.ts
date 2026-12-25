const apiBaseUrl = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

export interface HolderCredential {
  claimId: number;
  certificateId: string;
  certificateNumber: string | null;
  title: string;
  course: string;
  certificateType: string;
  issueDate: string | null;
  claimedAt: string | null;
  status: string;
  institutionName: string | null;
  visibility: "public" | "unlisted" | "private" | null;
  pdfDownloadPolicy: "private" | "link" | "public" | null;
  showRecipientName: boolean | null;
}

export interface CredentialSharingSettings {
  visibility: "public" | "unlisted" | "private";
  pdfDownloadPolicy: "private" | "link" | "public";
  showRecipientName: boolean;
  allowStructuredExport: boolean;
}

export interface HolderCredentialDetail {
  claimId: number;
  certificate: {
    certificateId: string;
    certificateNumber: string | null;
    studentName: string;
    course: string;
    certificateType: string;
    title: string;
    grade: string | null;
    issueDate: string | null;
    expiryDate: string | null;
    status: string;
    certificateHash: string;
    blockchainTxHash: string | null;
    blockchainNetwork: string | null;
    blockchainBlockNumber: string | null;
    registrationStatus: string;
    revocationStatus: string;
    revocationReason: string | null;
    issuedAt: string | null;
  };
  institutionName: string | null;
  sharing: CredentialSharingSettings | null;
  structuredCredentialAvailable: boolean;
}

export interface HolderInvitation {
  claimId: number;
  certificateId: string;
  title: string;
  institutionName: string | null;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  claimStatus: string;
}

export interface HolderDiscoverableCertificate {
  certificateId: string;
  title: string;
  institutionName: string | null;
  issueDate: string | null;
  expiryDate: string | null;
}

export interface HolderInstitutionCertificate {
  certificateId: string;
  title: string;
  institutionName: string | null;
  issueDate: string | null;
  expiryDate: string | null;
}

export interface HolderShareLink {
  id: number;
  allowPdfDownload: boolean;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface HolderClaimRequest {
  claimId: number;
  certificateId: string;
  title: string;
  institutionName: string | null;
  status: string;
  claimMethod: string;
  createdAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseCredentialSharingSettings(value: unknown): CredentialSharingSettings | null {
  if (value === null) return null;
  if (!isRecord(value)) {
    throw new Error("The credential service returned invalid sharing settings.");
  }

  const { visibility, pdfDownloadPolicy, showRecipientName, allowStructuredExport } = value;
  if (
    (visibility !== "public" && visibility !== "unlisted" && visibility !== "private") ||
    (pdfDownloadPolicy !== "private" && pdfDownloadPolicy !== "link" && pdfDownloadPolicy !== "public") ||
    typeof showRecipientName !== "boolean" ||
    typeof allowStructuredExport !== "boolean"
  ) {
    throw new Error("The credential service returned invalid sharing settings.");
  }

  return {
    visibility,
    pdfDownloadPolicy,
    showRecipientName,
    allowStructuredExport,
  };
}

async function request(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<Response> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body && !(options.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message =
      isRecord(body) && typeof body.message === "string"
        ? body.message
        : "The credential service could not complete this request.";
    throw new Error(message);
  }
  return response;
}

async function data(path: string, token: string, options?: RequestInit) {
  const body: unknown = await (await request(path, token, options)).json();
  if (!isRecord(body) || !isRecord(body.data)) {
    throw new Error("The credential service returned an invalid response.");
  }
  return body.data;
}

function parseCredential(value: unknown): HolderCredential {
  if (
    !isRecord(value) ||
    typeof value.claimId !== "number" ||
    typeof value.certificateId !== "string" ||
    typeof value.title !== "string" ||
    typeof value.course !== "string" ||
    (typeof value.claimedAt !== "string" && value.claimedAt !== null) ||
    typeof value.status !== "string"
  ) {
    throw new Error("The wallet returned an invalid credential.");
  }
  return value as unknown as HolderCredential;
}

export async function getHolderCredentials(token: string) {
  const result = await data("/holder/credentials", token);
  if (!Array.isArray(result.credentials)) {
    throw new Error("The wallet returned an invalid credential list.");
  }
  return result.credentials.map(parseCredential);
}

export async function getHolderCredential(token: string, certificateId: string) {
  const result = await data(
    `/holder/credentials/${encodeURIComponent(certificateId)}`,
    token,
  );
  if (!isRecord(result.credential)) {
    throw new Error("The wallet returned an invalid credential detail.");
  }
  return {
    ...(result.credential as unknown as HolderCredentialDetail),
    sharing: parseCredentialSharingSettings(result.credential.sharing),
  };
}

export async function getHolderInvitations(token: string) {
  const result = await data("/holder/credential-invitations", token);
  if (!Array.isArray(result.invitations)) {
    throw new Error("The wallet returned an invalid invitation list.");
  }
  return result.invitations as HolderInvitation[];
}

export async function getHolderDiscoverableCertificates(
  token: string,
  email?: string,
) {
  const emailQuery = email === undefined
    ? ""
    : `?email=${encodeURIComponent(email)}`;
  const result = await data(`/holder/certificate-discovery${emailQuery}`, token);
  if (!Array.isArray(result.certificates)) {
    throw new Error("The certificate service returned an invalid discovery list.");
  }
  return result.certificates.map((value): HolderDiscoverableCertificate => {
    if (
      !isRecord(value) ||
      typeof value.certificateId !== "string" ||
      typeof value.title !== "string" ||
      (typeof value.institutionName !== "string" &&
        value.institutionName !== null) ||
      (typeof value.issueDate !== "string" && value.issueDate !== null) ||
      (typeof value.expiryDate !== "string" && value.expiryDate !== null)
    ) {
      throw new Error("The certificate service returned an invalid discovery item.");
    }
    return {
      certificateId: value.certificateId,
      title: value.title,
      institutionName: value.institutionName,
      issueDate: value.issueDate,
      expiryDate: value.expiryDate,
    };
  });
}

export async function claimHolderDiscoveredCertificate(
  token: string,
  certificateId: string,
  email?: string,
) {
  const result = await data("/holder/certificate-discovery/claim", token, {
    method: "POST",
    body: JSON.stringify({
      certificateId,
      ...(email === undefined ? {} : { email }),
    }),
  });
  if (
    result.certificateId !== certificateId ||
    result.status !== "claimed"
  ) {
    throw new Error("The certificate service returned an invalid claim response.");
  }
  return { certificateId, status: "claimed" as const };
}

export async function getActiveIssuerInstitutions(token: string) {
  const result = await data(
    "/holder/certificate-discovery/institutions",
    token,
  );
  if (!Array.isArray(result.institutions)) {
    throw new Error("The institution service returned an invalid institution list.");
  }
  return result.institutions.filter(
    (institution): institution is string => typeof institution === "string",
  );
}

export async function searchHolderCertificatesByInstitution(
  token: string,
  institutionName: string,
  holderFullName: string,
  identification: {
    institutionReference?: string;
    prn?: string;
    seatNumber?: string;
    dateOfBirth?: string;
    motherName?: string;
  } = {},
) {
  const result = await data("/holder/certificate-discovery/institution-search", token, {
    method: "POST",
    body: JSON.stringify({
      institutionName,
      holderFullName,
      ...identification,
    }),
  });
  if (!Array.isArray(result.certificates)) {
    throw new Error("The certificate service returned an invalid discovery list.");
  }
  return result.certificates.map((value): HolderInstitutionCertificate => {
    if (
      !isRecord(value) ||
      typeof value.certificateId !== "string" ||
      typeof value.title !== "string" ||
      (typeof value.institutionName !== "string" &&
        value.institutionName !== null) ||
      (typeof value.issueDate !== "string" && value.issueDate !== null) ||
      (typeof value.expiryDate !== "string" && value.expiryDate !== null)
    ) {
      throw new Error("The certificate service returned an invalid discovery item.");
    }
    return {
      certificateId: value.certificateId,
      title: value.title,
      institutionName: value.institutionName,
      issueDate: value.issueDate,
      expiryDate: value.expiryDate,
    };
  });
}

export async function sendInstitutionClaimEmailOtp(
  token: string,
  certificateId: string,
  institutionName: string,
  holderFullName: string,
  identification: {
    institutionReference?: string;
    prn?: string;
    seatNumber?: string;
    dateOfBirth?: string;
    motherName?: string;
  } = {},
) {
  const result = await data(
    "/holder/certificate-discovery/institution-email-otp/send",
    token,
    {
      method: "POST",
      body: JSON.stringify({
        certificateId,
        institutionName,
        holderFullName,
        ...identification,
      }),
    },
  );
  return {
    message: typeof result.message === "string" ? result.message : "Verification code sent.",
    maskedEmail: typeof result.maskedEmail === "string" ? result.maskedEmail : "",
  };
}

export async function verifyInstitutionClaimEmailOtp(
  token: string,
  certificateId: string,
  institutionName: string,
  holderFullName: string,
  otp: string,
  identification: {
    institutionReference?: string;
    prn?: string;
    seatNumber?: string;
    dateOfBirth?: string;
    motherName?: string;
  } = {},
) {
  const result = await data(
    "/holder/certificate-discovery/institution-email-otp/verify",
    token,
    {
      method: "POST",
      body: JSON.stringify({
        certificateId,
        institutionName,
        holderFullName,
        otp,
        ...identification,
      }),
    },
  );
  return typeof result.message === "string"
    ? result.message
    : "Email verified successfully.";
}

export type ClaimProofType =
  | "student_id"
  | "government_id"
  | "physical_marksheet"
  | "admission_receipt"
  | "bonafide_letter"
  | "other";

export const CLAIM_PROOF_TYPE_OPTIONS: ReadonlyArray<{
  value: ClaimProofType;
  label: string;
}> = [
  { value: "student_id", label: "College / Student ID card" },
  { value: "government_id", label: "Government photo ID" },
  { value: "physical_marksheet", label: "Physical marksheet / certificate copy" },
  { value: "admission_receipt", label: "Admission / fee receipt" },
  { value: "bonafide_letter", label: "Bonafide / institution letter" },
  { value: "other", label: "Other supporting document" },
];

export async function requestInstitutionCertificateApproval(
  token: string,
  certificateId: string,
  institutionName: string,
  holderFullName: string,
  identification: {
    institutionReference?: string;
    prn?: string;
    seatNumber?: string;
    dateOfBirth?: string;
    motherName?: string;
  } = {},
  evidence?: {
    proofType: ClaimProofType;
    note?: string;
    file: File;
  },
) {
  if (!evidence) {
    throw new Error("Upload a supporting proof document to request institutional approval.");
  }
  const formData = new FormData();
  formData.append("certificateId", certificateId);
  formData.append("institutionName", institutionName);
  if (holderFullName) formData.append("holderFullName", holderFullName);
  if (identification.institutionReference) {
    formData.append("institutionReference", identification.institutionReference);
  }
  if (identification.prn) formData.append("prn", identification.prn);
  if (identification.seatNumber) formData.append("seatNumber", identification.seatNumber);
  if (identification.dateOfBirth) formData.append("dateOfBirth", identification.dateOfBirth);
  if (identification.motherName) formData.append("motherName", identification.motherName);
  formData.append("proofType", evidence.proofType);
  if (evidence.note?.trim()) formData.append("note", evidence.note.trim());
  formData.append("file", evidence.file);

  return data(
    "/holder/certificate-discovery/institution-request",
    token,
    {
      method: "POST",
      body: formData,
    },
  );
}

export async function claimHolderCertificateByInstitution(
  token: string,
  certificateId: string,
  institutionName: string,
  holderFullName: string,
  identification: {
    institutionReference?: string;
    prn?: string;
    seatNumber?: string;
    dateOfBirth?: string;
    motherName?: string;
  } = {},
) {
  const result = await data("/holder/certificate-discovery/institution-claim", token, {
    method: "POST",
    body: JSON.stringify({
      certificateId,
      institutionName,
      holderFullName,
      ...identification,
    }),
  });
  if (
    result.certificateId !== certificateId ||
    result.status !== "claimed"
  ) {
    throw new Error("The certificate service returned an invalid claim response.");
  }
  return { certificateId, status: "claimed" as const };
}

export async function getHolderClaimRequests(token: string) {
  const result = await data("/holder/claim-requests", token);
  if (!Array.isArray(result.claims)) {
    throw new Error("The wallet returned an invalid claim-request list.");
  }
  return result.claims as HolderClaimRequest[];
}

export async function sendClaimEmailOtp(
  token: string,
  email?: string,
  claimId?: number,
  invitationToken?: string,
) {
  const result = await data("/holder/claim-email-otp/send", token, {
    method: "POST",
    body: JSON.stringify({
      ...(email === undefined ? {} : { email }),
      ...(claimId === undefined ? {} : { claimId }),
      ...(invitationToken === undefined ? {} : { invitationToken }),
    }),
  });
  if (
    typeof result.message !== "string" ||
    !result.message.trim() ||
    typeof result.maskedEmail !== "string" ||
    !result.maskedEmail.trim()
  ) {
    throw new Error("The email verification service returned an invalid response.");
  }
  return {
    message: result.message,
    maskedEmail: result.maskedEmail,
  };
}

export async function verifyClaimEmailOtp(
  token: string,
  otp: string,
  email?: string,
  claimId?: number,
  invitationToken?: string,
) {
  const result = await data("/holder/claim-email-otp/verify", token, {
    method: "POST",
    body: JSON.stringify({
      otp,
      ...(email === undefined ? {} : { email }),
      ...(claimId === undefined ? {} : { claimId }),
      ...(invitationToken === undefined ? {} : { invitationToken }),
    }),
  });
  if (typeof result.message !== "string") {
    throw new Error("The email verification service returned an invalid response.");
  }
  return result.message;
}

export async function updateCredentialSharing(
  token: string,
  certificateId: string,
  settings: CredentialSharingSettings,
) {
  return data(
    `/holder/credentials/${encodeURIComponent(certificateId)}/sharing`,
    token,
    {
      method: "PATCH",
      body: JSON.stringify({
        visibility: settings.visibility,
        pdfDownloadPolicy: settings.pdfDownloadPolicy,
        showRecipientName: settings.showRecipientName,
        allowStructuredExport: settings.allowStructuredExport,
      }),
    },
  );
}

export async function createCredentialShareLink(
  token: string,
  certificateId: string,
  expiresInDays: number,
  allowPdfDownload: boolean,
) {
  const result = await data(
    `/holder/credentials/${encodeURIComponent(certificateId)}/share-links`,
    token,
    {
      method: "POST",
      body: JSON.stringify({ expiresInDays, allowPdfDownload }),
    },
  );
  if (!isRecord(result.link) || typeof result.link.url !== "string") {
    throw new Error("The share service returned an invalid link.");
  }
  return result.link as { id: number; url: string; expiresAt: string; allowPdfDownload: boolean };
}

export async function getCredentialShareLinks(
  token: string,
  certificateId: string,
) {
  const result = await data(
    `/holder/credentials/${encodeURIComponent(certificateId)}/share-links`,
    token,
  );
  if (!Array.isArray(result.links)) {
    throw new Error("The share service returned an invalid link list.");
  }
  return result.links as HolderShareLink[];
}

export async function revokeCredentialShareLink(
  token: string,
  certificateId: string,
  linkId: number,
) {
  await request(
    `/holder/credentials/${encodeURIComponent(certificateId)}/share-links/${linkId}`,
    token,
    { method: "DELETE" },
  );
}

export async function downloadHolderCredentialPdf(
  token: string,
  certificateId: string,
) {
  const blob = await (await request(
    `/holder/credentials/${encodeURIComponent(certificateId)}/pdf`,
    token,
  )).blob();
  if (blob.size === 0) {
    throw new Error("The original certificate PDF is empty.");
  }
  const header = new TextDecoder().decode(
    await blob.slice(0, 1024).arrayBuffer(),
  );
  if (!header.includes("%PDF-")) {
    throw new Error("The certificate service did not return a valid PDF.");
  }
  return blob;
}

export async function exportHolderCredential(
  token: string,
  certificateId: string,
) {
  return (await request(
    `/holder/credentials/${encodeURIComponent(certificateId)}/export`,
    token,
  )).json();
}

export async function publicVerifyClaimInvitation(
  claimId: number,
  invitationToken: string,
) {
  const response = await fetch(`${apiBaseUrl}/claims/invitation/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ claimId, token: invitationToken }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      isRecord(body) && typeof body.message === "string"
        ? body.message
        : "The invitation could not be verified.";
    throw new Error(message);
  }
  if (!isRecord(body) || !isRecord(body.data)) {
    throw new Error("The invitation service returned an invalid response.");
  }
  return body.data as {
    claimId: number;
    certificateId: string;
    title: string;
    institutionName: string | null;
    recipientEmailMasked: string;
  };
}

export async function verifyClaimInvitation(
  token: string,
  claimId: number,
  invitationToken: string,
) {
  const result = await data("/credential-claims/verify-token", token, {
    method: "POST",
    body: JSON.stringify({ claimId, token: invitationToken }),
  });
  return result as {
    claimId: number;
    certificateId: string;
    title: string;
    institutionName: string | null;
  };
}

export async function completeCredentialClaim(
  token: string,
  claimId: number,
  invitationToken: string,
) {
  return data("/credential-claims/complete", token, {
    method: "POST",
    body: JSON.stringify({ claimId, token: invitationToken }),
  });
}

export async function verifyHolderClaimCode(token: string, code: string) {
  const result = await data("/claims/code/verify", token, {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  if (
    typeof result.claimId !== "number" ||
    typeof result.certificateId !== "string" ||
    typeof result.title !== "string"
  ) {
    throw new Error("The claim service returned an invalid code response.");
  }
  return result as {
    claimId: number;
    certificateId: string;
    title: string;
    institutionName: string | null;
  };
}

export async function completeHolderClaimWithCode(token: string, code: string) {
  const result = await data("/claims/code/complete", token, {
    method: "POST",
    body: JSON.stringify({ code }),
  });
  if (result.status !== "claimed" || typeof result.certificateId !== "string") {
    throw new Error("The claim service returned an invalid completion response.");
  }
  return result as { certificateId: string; status: "claimed" };
}

export async function requestCredentialDiscovery(
  token: string,
  institutionName: string,
  institutionReference: string,
) {
  return data("/credentials/discover", token, {
    method: "POST",
    body: JSON.stringify({ institutionName, institutionReference }),
  });
}
