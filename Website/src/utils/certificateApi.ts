export type CertificateStatus =
  | "pending_registration"
  | "issued"
  | "registration_failed"
  | "revocation_pending"
  | "revoked"
  | "expired";

export interface CertificateRecord {
  id: number;
  certificateId: string;
  certificateNumber: string | null;
  studentName: string;
  course: string;
  certificateType: string;
  title: string;
  grade: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  status: CertificateStatus;
  certificateHash: string;
  blockchainTxHash: string | null;
  blockchainNetwork: string | null;
  contractAddress: string | null;
  blockchainBlockNumber: string | null;
  registrationStatus: "not_submitted" | "submitted" | "confirmed" | "failed";
  revocationStatus: "not_submitted" | "submitted" | "confirmed" | "failed";
  revocationReason: string | null;
  verificationUrl: string | null;
  issuedAt: string | null;
}

export interface CertificateIssueInput {
  studentName: string;
  certificateNumber: string | null;
  certificateType: string;
  title: string;
  course: string;
  grade: string | null;
  issueDate: string;
  expiryDate: string | null;
  recipientId?: number | null;
  recipientDetails?: {
    email: string | null;
    institutionReference: string | null;
    contactVerified: boolean;
    contactVerificationEvidence?: string;
  };
  templateId?: number | null;
  templateVersionId?: number | null;
  templateValues?: Record<string, string>;
}

export interface CertificateListResult {
  certificates: CertificateRecord[];
  pagination: { page: number; pageSize: number; total: number };
}

export interface IssuerCertificateStats {
  total: number;
  issued: number;
  pendingRegistration: number;
  failedRegistration: number;
  revoked: number;
  issuedThisMonth: number;
}

export interface BulkImportDocument {
  id: number;
  rowNumber: number;
  status: string;
  error: string | null;
  certificateId: string | null;
}

export type BulkConsolidationStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export interface BatchConsolidationSummary {
  jobId: number;
  batchStatus: "queued" | "processing" | "completed" | "completed_with_errors" | "failed";
  totalDocuments: number;
  completedDocuments: number;
  failedDocuments: number;
  consolidationStatus: BulkConsolidationStatus;
  filename: string | null;
  fileSize: number | null;
  pageCount: number | null;
  error: string | null;
  createdAt: string;
  consolidatedAt: string | null;
  canDownload: boolean;
  canRetry: boolean;
}

export interface BulkImportJob {
  id: number;
  status: "queued" | "processing" | "completed" | "completed_with_errors" | "failed";
  totalDocuments: number;
  completedDocuments: number;
  failedDocuments: number;
  consolidation?: BatchConsolidationSummary;
  documents: BulkImportDocument[];
}

export interface CertificateAuditRecord {
  id: number;
  certificateId: string;
  action: string;
  metadata: Record<string, string | number | null> | null;
  createdAt: string;
}

export interface CertificateVerificationResult {
  valid: boolean;
  status: string;
  certificate?: {
    certificateId: string;
    certificateNumber: string | null;
    studentName: string;
    title: string;
    course: string;
    grade: string | null;
    issueDate: string | null;
    institutionName: string | null;
    certificateHash: string;
    blockchainNetwork: string | null;
    blockchainTxHash: string | null;
  };
}

export interface PublicCredentialPageData {
  certificateId: string;
  valid: boolean;
  status: string;
  signedProofValid: boolean;
  blockchainProofStatus: "confirmed" | "pending" | "mismatch" | "not_checked";
  credential: {
    title: string;
    issueDate: string | null;
    institutionName: string | null;
    recipientName?: string;
  };
  sharing: {
    visibility: "public" | "unlisted" | "private";
    pdfDownloadPolicy: "private" | "link" | "public";
    canDownloadPdf: boolean;
  };
}

const apiBaseUrl = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

async function parseResponse(response: Response): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string"
        ? body.message
        : "The certificate service could not complete this request.";
    throw new Error(message);
  }
  return body;
}

async function certificateRequest(
  path: string,
  token: string,
  options: RequestInit = {},
) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  return parseResponse(response);
}

function getData(response: unknown): Record<string, unknown> {
  if (
    typeof response !== "object" ||
    response === null ||
    !("data" in response) ||
    typeof response.data !== "object" ||
    response.data === null
  ) {
    throw new Error("The certificate service returned an invalid response.");
  }
  return response.data as Record<string, unknown>;
}

function parseCertificate(value: unknown): CertificateRecord {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    typeof value.id !== "number" ||
    !("certificateId" in value) ||
    typeof value.certificateId !== "string" ||
    !("studentName" in value) ||
    typeof value.studentName !== "string" ||
    !("course" in value) ||
    typeof value.course !== "string" ||
    !("certificateType" in value) ||
    typeof value.certificateType !== "string" ||
    !("title" in value) ||
    typeof value.title !== "string" ||
    !("status" in value) ||
    ![
      "pending_registration",
      "issued",
      "registration_failed",
      "revocation_pending",
      "revoked",
      "expired",
    ].includes(String(value.status)) ||
    !("certificateHash" in value) ||
    typeof value.certificateHash !== "string" ||
    !("registrationStatus" in value) ||
    !["not_submitted", "submitted", "confirmed", "failed"].includes(
      String(value.registrationStatus),
    )
  ) {
    throw new Error("The certificate service returned an invalid certificate.");
  }

  const record = value as Record<string, unknown>;
  const nullableString = (key: string) => {
    const item = key in record ? record[key] : null;
    if (item !== null && typeof item !== "string") {
      throw new Error("The certificate service returned invalid certificate data.");
    }
    return item;
  };

  const revocationStatus = nullableString("revocationStatus");
  if (
    revocationStatus !== "not_submitted" &&
    revocationStatus !== "submitted" &&
    revocationStatus !== "confirmed" &&
    revocationStatus !== "failed"
  ) {
    throw new Error("The certificate service returned an invalid revocation status.");
  }

  return {
    id: value.id,
    certificateId: value.certificateId,
    certificateNumber: nullableString("certificateNumber"),
    studentName: value.studentName,
    course: value.course,
    certificateType: value.certificateType,
    title: value.title,
    grade: nullableString("grade"),
    issueDate: nullableString("issueDate"),
    expiryDate: nullableString("expiryDate"),
    status: value.status as CertificateStatus,
    certificateHash: value.certificateHash,
    blockchainTxHash: nullableString("blockchainTxHash"),
    blockchainNetwork: nullableString("blockchainNetwork"),
    contractAddress: nullableString("contractAddress"),
    blockchainBlockNumber: nullableString("blockchainBlockNumber"),
    registrationStatus: value.registrationStatus as CertificateRecord["registrationStatus"],
    revocationStatus,
    revocationReason: nullableString("revocationReason"),
    verificationUrl: nullableString("verificationUrl"),
    issuedAt: nullableString("issuedAt"),
  };
}

export async function issueCertificate(
  token: string,
  input: CertificateIssueInput,
): Promise<CertificateRecord> {
  const response = await certificateRequest("/certificates/issue", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return parseCertificate(getData(response).certificate);
}

export async function createIssuerRecipient(
  token: string,
  input: {
    recipientName: string;
    email?: string | null;
    institutionReference?: string | null;
  },
): Promise<{ id: number }> {
  const data = getData(await certificateRequest("/issuer/recipients", token, {
    method: "POST",
    body: JSON.stringify(input),
  }));
  if (
    typeof data.recipient !== "object" ||
    data.recipient === null ||
    !("id" in data.recipient) ||
    typeof data.recipient.id !== "number"
  ) {
    throw new Error("The issuer service returned an invalid recipient record.");
  }
  return { id: data.recipient.id };
}

export async function verifyIssuerRecipientContact(
  token: string,
  recipientId: number,
  evidence: string,
): Promise<void> {
  await certificateRequest(
    `/issuer/recipients/${recipientId}/verify-contact`,
    token,
    {
      method: "POST",
      body: JSON.stringify({ confirmation: true, evidence }),
    },
  );
}

export async function queueIssuerClaimInvitation(
  token: string,
  certificateId: string,
): Promise<void> {
  await certificateRequest(
    `/issuer/credentials/${encodeURIComponent(certificateId)}/invitations`,
    token,
    { method: "POST" },
  );
}

export async function listActiveBulkImportJobs(
  token: string,
): Promise<{ id: number; status: string; totalDocuments: number; completedDocuments: number; failedDocuments: number; createdAt: string }[]> {
  const data = getData(await certificateRequest("/issuer/import-jobs", token));
  if (!Array.isArray(data.jobs)) throw new Error("The issuer service returned an invalid job list.");
  return data.jobs as { id: number; status: string; totalDocuments: number; completedDocuments: number; failedDocuments: number; createdAt: string }[];
}

export async function createBulkImportJob(
  token: string,
  idempotencyKey: string,
  rows: Record<string, string | null>[],
): Promise<BulkImportJob> {
  const data = getData(await certificateRequest("/issuer/import-jobs", token, {
    method: "POST",
    body: JSON.stringify({ idempotencyKey, rows }),
  }));
  return parseBulkImportJob(data.job);
}

export async function getBulkImportJob(
  token: string,
  jobId: number,
): Promise<BulkImportJob> {
  const data = getData(await certificateRequest(`/issuer/import-jobs/${jobId}`, token));
  return parseBulkImportJob(data.job);
}

function parseBatchConsolidationSummary(
  value: unknown,
): BatchConsolidationSummary {
  if (
    typeof value !== "object" ||
    value === null ||
    !("jobId" in value) ||
    typeof value.jobId !== "number" ||
    !("batchStatus" in value) ||
    !["queued", "processing", "completed", "completed_with_errors", "failed"].includes(
      String(value.batchStatus),
    ) ||
    !("totalDocuments" in value) ||
    typeof value.totalDocuments !== "number" ||
    !("completedDocuments" in value) ||
    typeof value.completedDocuments !== "number" ||
    !("failedDocuments" in value) ||
    typeof value.failedDocuments !== "number" ||
    !("consolidationStatus" in value) ||
    !["pending", "processing", "completed", "failed"].includes(
      String(value.consolidationStatus),
    ) ||
    !("createdAt" in value) ||
    typeof value.createdAt !== "string" ||
    !("canDownload" in value) ||
    typeof value.canDownload !== "boolean" ||
    !("canRetry" in value) ||
    typeof value.canRetry !== "boolean"
  ) {
    throw new Error("The issuer service returned invalid consolidation details.");
  }

  const record = value as Record<string, unknown>;
  const nullableString = (key: string) => {
    const item = key in record ? record[key] : null;
    return typeof item === "string" ? item : null;
  };
  const nullableNumber = (key: string) => {
    const item = key in record ? record[key] : null;
    return typeof item === "number" ? item : null;
  };

  return {
    jobId: value.jobId,
    batchStatus: value.batchStatus as BatchConsolidationSummary["batchStatus"],
    totalDocuments: value.totalDocuments,
    completedDocuments: value.completedDocuments,
    failedDocuments: value.failedDocuments,
    consolidationStatus: value.consolidationStatus as BulkConsolidationStatus,
    filename: nullableString("filename"),
    fileSize: nullableNumber("fileSize"),
    pageCount: nullableNumber("pageCount"),
    error: nullableString("error"),
    createdAt: value.createdAt,
    consolidatedAt: nullableString("consolidatedAt"),
    canDownload: value.canDownload,
    canRetry: value.canRetry,
  };
}

export async function listBulkImportHistory(
  token: string,
  limit = 20,
): Promise<BatchConsolidationSummary[]> {
  const data = getData(
    await certificateRequest(`/issuer/import-jobs/history?limit=${limit}`, token),
  );
  if (!Array.isArray(data.batches)) {
    throw new Error("The issuer service returned an invalid batch history.");
  }
  return data.batches.map(parseBatchConsolidationSummary);
}

export async function getBulkConsolidationStatus(
  token: string,
  jobId: number,
): Promise<BatchConsolidationSummary> {
  const data = getData(
    await certificateRequest(`/issuer/import-jobs/${jobId}/consolidation`, token),
  );
  return parseBatchConsolidationSummary(data.consolidation);
}

export async function downloadConsolidatedBatchPdf(
  token: string,
  jobId: number,
): Promise<Blob> {
  const response = await fetch(
    `${apiBaseUrl}/issuer/import-jobs/${jobId}/consolidated/download`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) {
    await parseResponse(response);
    throw new Error("Consolidated PDF download failed.");
  }
  return response.blob();
}

export async function retryBulkConsolidation(
  token: string,
  jobId: number,
): Promise<{ alreadyCompleted: boolean; consolidation: BatchConsolidationSummary }> {
  const data = getData(
    await certificateRequest(`/issuer/import-jobs/${jobId}/consolidation/retry`, token, {
      method: "POST",
    }),
  );
  return {
    alreadyCompleted: Boolean(data.alreadyCompleted),
    consolidation: parseBatchConsolidationSummary(data.consolidation),
  };
}

function parseBulkImportJob(value: unknown): BulkImportJob {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    typeof value.id !== "number" ||
    !("status" in value) ||
    !["queued", "processing", "completed", "completed_with_errors", "failed"].includes(String(value.status)) ||
    !("totalDocuments" in value) ||
    typeof value.totalDocuments !== "number" ||
    !("completedDocuments" in value) ||
    typeof value.completedDocuments !== "number" ||
    !("failedDocuments" in value) ||
    typeof value.failedDocuments !== "number" ||
    !("documents" in value) ||
    !Array.isArray(value.documents)
  ) {
    throw new Error("The issuer service returned invalid bulk-job details.");
  }
  const documents = value.documents.map((document: unknown) => {
    if (
      typeof document !== "object" ||
      document === null ||
      !("id" in document) ||
      typeof document.id !== "number" ||
      !("rowNumber" in document) ||
      typeof document.rowNumber !== "number" ||
      !("status" in document) ||
      typeof document.status !== "string" ||
      !("error" in document) ||
      !(typeof document.error === "string" || document.error === null) ||
      !("certificateId" in document) ||
      !(typeof document.certificateId === "string" || document.certificateId === null)
    ) {
      throw new Error("The issuer service returned an invalid bulk-job row.");
    }
    return {
      id: document.id,
      rowNumber: document.rowNumber,
      status: document.status,
      error: document.error,
      certificateId: document.certificateId,
    };
  });
  const consolidation =
    "consolidation" in value && value.consolidation !== undefined && value.consolidation !== null
      ? parseBatchConsolidationSummary(value.consolidation)
      : undefined;
  return {
    id: value.id,
    status: value.status as BulkImportJob["status"],
    totalDocuments: value.totalDocuments,
    completedDocuments: value.completedDocuments,
    failedDocuments: value.failedDocuments,
    ...(consolidation ? { consolidation } : {}),
    documents,
  };
}

export async function listCertificates(
  token: string,
  options: { search: string; status: string; page: number; pageSize: number },
): Promise<CertificateListResult> {
  const query = new URLSearchParams({
    page: String(options.page),
    pageSize: String(options.pageSize),
  });
  if (options.search) query.set("search", options.search);
  if (options.status !== "all") query.set("status", options.status);
  const data = getData(
    await certificateRequest(`/certificates?${query}`, token),
  );
  if (
    !Array.isArray(data.certificates) ||
    typeof data.pagination !== "object" ||
    data.pagination === null
  ) {
    throw new Error("The certificate service returned an invalid certificate list.");
  }
  const pagination = data.pagination;
  if (
    !("page" in pagination) ||
    typeof pagination.page !== "number" ||
    !("pageSize" in pagination) ||
    typeof pagination.pageSize !== "number" ||
    !("total" in pagination) ||
    typeof pagination.total !== "number"
  ) {
    throw new Error("The certificate service returned invalid pagination.");
  }
  return {
    certificates: data.certificates.map(parseCertificate),
    pagination: {
      page: pagination.page,
      pageSize: pagination.pageSize,
      total: pagination.total,
    },
  };
}

export async function getCertificate(
  token: string,
  certificateId: string,
): Promise<CertificateRecord> {
  const data = getData(
    await certificateRequest(
      `/certificates/${encodeURIComponent(certificateId)}`,
      token,
    ),
  );
  return parseCertificate(data.certificate);
}

export async function downloadCertificate(
  token: string,
  certificateId: string,
): Promise<Blob> {
  const response = await fetch(
    `${apiBaseUrl}/certificates/${encodeURIComponent(certificateId)}/download`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) {
    await parseResponse(response);
    throw new Error("Certificate download failed.");
  }
  return response.blob();
}

export async function retryRegistration(
  token: string,
  certificateId: string,
): Promise<CertificateRecord> {
  const data = getData(
    await certificateRequest(
      `/certificates/${encodeURIComponent(certificateId)}/registration/retry`,
      token,
      { method: "POST" },
    ),
  );
  return parseCertificate(data.certificate);
}

export async function revokeCertificate(
  token: string,
  certificateId: string,
  reason: string,
): Promise<CertificateRecord> {
  const data = getData(
    await certificateRequest(
      `/certificates/${encodeURIComponent(certificateId)}/revoke`,
      token,
      { method: "POST", body: JSON.stringify({ reason }) },
    ),
  );
  return parseCertificate(data.certificate);
}

export async function retryRevocation(
  token: string,
  certificateId: string,
): Promise<CertificateRecord> {
  const data = getData(
    await certificateRequest(
      `/certificates/${encodeURIComponent(certificateId)}/revoke/retry`,
      token,
      { method: "POST" },
    ),
  );
  return parseCertificate(data.certificate);
}

export async function getIssuerCertificateStats(
  token: string,
): Promise<IssuerCertificateStats> {
  const data = getData(
    await certificateRequest("/issuer/dashboard/stats", token),
  );
  if (
    typeof data.stats !== "object" ||
    data.stats === null ||
    !("total" in data.stats) ||
    typeof data.stats.total !== "number" ||
    !("issued" in data.stats) ||
    typeof data.stats.issued !== "number" ||
    !("pendingRegistration" in data.stats) ||
    typeof data.stats.pendingRegistration !== "number" ||
    !("failedRegistration" in data.stats) ||
    typeof data.stats.failedRegistration !== "number" ||
    !("revoked" in data.stats) ||
    typeof data.stats.revoked !== "number" ||
    !("issuedThisMonth" in data.stats) ||
    typeof data.stats.issuedThisMonth !== "number"
  ) {
    throw new Error("The issuer service returned invalid dashboard statistics.");
  }
  return {
    total: data.stats.total,
    issued: data.stats.issued,
    pendingRegistration: data.stats.pendingRegistration,
    failedRegistration: data.stats.failedRegistration,
    revoked: data.stats.revoked,
    issuedThisMonth: data.stats.issuedThisMonth,
  };
}

export async function getIssuerAuditLogs(
  token: string,
  limit = 100,
): Promise<CertificateAuditRecord[]> {
  const data = getData(
    await certificateRequest(`/issuer/audit-logs?limit=${limit}`, token),
  );
  if (!Array.isArray(data.logs)) {
    throw new Error("The issuer service returned an invalid audit log list.");
  }
  return data.logs.map((log: unknown) => {
    if (
      typeof log !== "object" ||
      log === null ||
      !("id" in log) ||
      typeof log.id !== "number" ||
      !("certificateId" in log) ||
      typeof log.certificateId !== "string" ||
      !("action" in log) ||
      typeof log.action !== "string" ||
      !("createdAt" in log) ||
      typeof log.createdAt !== "string"
    ) {
      throw new Error("The issuer service returned an invalid audit record.");
    }
    const metadata = "metadata" in log ? log.metadata : null;
    return {
      id: log.id,
      certificateId: log.certificateId,
      action: log.action,
      metadata:
        typeof metadata === "object" && metadata !== null
          ? (metadata as Record<string, string | number | null>)
          : null,
      createdAt: log.createdAt,
    };
  });
}

export async function verifyCertificateByQr(
  certificateId: string,
  token: string,
): Promise<CertificateVerificationResult> {
  const query = new URLSearchParams({ token });
  const response = await fetch(
    `${apiBaseUrl}/verification/${encodeURIComponent(certificateId)}?${query}`,
  );
  const body = await parseResponse(response);
  if (
    typeof body !== "object" ||
    body === null ||
    !("data" in body) ||
    typeof body.data !== "object" ||
    body.data === null ||
    !("valid" in body.data) ||
    typeof body.data.valid !== "boolean" ||
    !("status" in body.data) ||
    typeof body.data.status !== "string"
  ) {
    throw new Error("The verification service returned an invalid response.");
  }
  const result = body.data as Record<string, unknown>;
  const status = result.status;
  if (result.valid !== true) {
    return { valid: false, status: status as string };
  }
  if (
    !("certificate" in result) ||
    typeof result.certificate !== "object" ||
    result.certificate === null
  ) {
    throw new Error("The verification service returned incomplete certificate data.");
  }
  const certificate = result.certificate;
  if (
    !("certificateId" in certificate) ||
    typeof certificate.certificateId !== "string" ||
    !("studentName" in certificate) ||
    typeof certificate.studentName !== "string" ||
    !("title" in certificate) ||
    typeof certificate.title !== "string" ||
    !("course" in certificate) ||
    typeof certificate.course !== "string" ||
    !("certificateHash" in certificate) ||
    typeof certificate.certificateHash !== "string"
  ) {
    throw new Error("The verification service returned invalid certificate data.");
  }
  const nullableValue = (key: string) => {
    const record = certificate as Record<string, unknown>;
    const value = key in record ? record[key] : null;
    if (value !== null && typeof value !== "string") {
      throw new Error("The verification service returned invalid certificate data.");
    }
    return typeof value === "string" ? value : null;
  };

  return {
    valid: true,
    status: status as string,
    certificate: {
      certificateId: certificate.certificateId,
      certificateNumber: nullableValue("certificateNumber"),
      studentName: certificate.studentName,
      title: certificate.title,
      course: certificate.course,
      grade: nullableValue("grade"),
      issueDate: nullableValue("issueDate"),
      institutionName: nullableValue("institutionName"),
      certificateHash: certificate.certificateHash,
      blockchainNetwork: nullableValue("blockchainNetwork"),
      blockchainTxHash: nullableValue("blockchainTxHash"),
    },
  };
}

export async function getPublicCredential(
  certificateId: string,
  shareToken?: string,
): Promise<PublicCredentialPageData> {
  const query = new URLSearchParams();
  if (shareToken) query.set("share", shareToken);
  const queryString = query.toString();
  const suffix = queryString ? `?${queryString}` : "";
  const response = await fetch(
    `${apiBaseUrl}/public/credentials/${encodeURIComponent(certificateId)}${suffix}`,
  );
  const body = await parseResponse(response);
  if (
    typeof body !== "object" ||
    body === null ||
    !("data" in body) ||
    typeof body.data !== "object" ||
    body.data === null
  ) {
    throw new Error("The credential service returned an invalid public credential.");
  }

  const { data } = body;
  if (
    !("certificateId" in data) ||
    data.certificateId !== certificateId ||
    !("valid" in data) ||
    typeof data.valid !== "boolean" ||
    !("status" in data) ||
    typeof data.status !== "string" ||
    !("signedProofValid" in data) ||
    typeof data.signedProofValid !== "boolean" ||
    !("blockchainProofStatus" in data) ||
    !["confirmed", "pending", "mismatch", "not_checked"].includes(
      String(data.blockchainProofStatus),
    ) ||
    !("credential" in data) ||
    typeof data.credential !== "object" ||
    data.credential === null ||
    !("title" in data.credential) ||
    typeof data.credential.title !== "string" ||
    !("issueDate" in data.credential) ||
    !(typeof data.credential.issueDate === "string" || data.credential.issueDate === null) ||
    !("institutionName" in data.credential) ||
    !(
      typeof data.credential.institutionName === "string" ||
      data.credential.institutionName === null
    ) ||
    !("sharing" in data) ||
    typeof data.sharing !== "object" ||
    data.sharing === null ||
    !("visibility" in data.sharing) ||
    !["public", "unlisted", "private"].includes(String(data.sharing.visibility)) ||
    !("pdfDownloadPolicy" in data.sharing) ||
    !["private", "link", "public"].includes(String(data.sharing.pdfDownloadPolicy)) ||
    !("canDownloadPdf" in data.sharing) ||
    typeof data.sharing.canDownloadPdf !== "boolean" ||
    ("recipientName" in data.credential && typeof data.credential.recipientName !== "string")
  ) {
    throw new Error("The credential service returned invalid public credential data.");
  }

  return {
    certificateId: data.certificateId,
    valid: data.valid,
    status: data.status,
    signedProofValid: data.signedProofValid,
    blockchainProofStatus: data.blockchainProofStatus as PublicCredentialPageData["blockchainProofStatus"],
    credential: {
      title: data.credential.title,
      issueDate: data.credential.issueDate,
      institutionName: data.credential.institutionName,
      ...("recipientName" in data.credential && typeof data.credential.recipientName === "string"
        ? { recipientName: data.credential.recipientName }
        : {}),
    },
    sharing: {
      visibility: data.sharing.visibility as PublicCredentialPageData["sharing"]["visibility"],
      pdfDownloadPolicy: data.sharing.pdfDownloadPolicy as PublicCredentialPageData["sharing"]["pdfDownloadPolicy"],
      canDownloadPdf: data.sharing.canDownloadPdf,
    },
  };
}

export type AnalyticsDays = 7 | 30 | 90 | 365;

export interface AnalyticsData {
  window: { days: number; unit: string; from: string; to: string };
  issuanceTrend: { bucket: string; value: number }[];
  revocationTrend: { bucket: string; value: number }[];
  claimTrend: { bucket: string; claimed: number; requested: number; rejected: number }[];
  typeBreakdown: { type: string; count: number }[];
  statusBreakdown: { status: string; count: number }[];
  blockchain: { confirmed: number; submitted: number; failed: number; notSubmitted: number };
}

export async function getIssuerAnalytics(
  token: string,
  days: AnalyticsDays,
): Promise<AnalyticsData> {
  const data = getData(
    await certificateRequest(`/issuer/analytics?days=${days}`, token),
  );
  if (
    !Array.isArray(data.issuanceTrend) ||
    !Array.isArray(data.revocationTrend) ||
    !Array.isArray(data.claimTrend) ||
    !Array.isArray(data.typeBreakdown) ||
    !Array.isArray(data.statusBreakdown) ||
    typeof data.blockchain !== "object" || data.blockchain === null
  ) {
    throw new Error("The analytics service returned an invalid response.");
  }
  return data as unknown as AnalyticsData;
}

export async function downloadPublicCredentialPdf(
  certificateId: string,
  shareToken?: string,
): Promise<Blob> {
  const query = new URLSearchParams();
  if (shareToken) query.set("share", shareToken);
  const queryString = query.toString();
  const suffix = queryString ? `?${queryString}` : "";
  const response = await fetch(
    `${apiBaseUrl}/public/credentials/${encodeURIComponent(certificateId)}/download${suffix}`,
  );
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const message =
      typeof body === "object" && body !== null && "message" in body && typeof body.message === "string"
        ? body.message
        : "PDF download is not available.";
    throw new Error(message);
  }
  return response.blob();
}

export interface BulkVerificationItem {
  id: number;
  jobId: number;
  pageNumber: number;
  status: "queued" | "processing" | "completed" | "failed";
  finalStatus: "VERIFIED" | "INVALID" | "INCONCLUSIVE" | "MANUAL_REVIEW" | "NOT_FOUND" | "REVOKED" | "EXPIRED" | null;
  holderName: string | null;
  certificateNumber: string | null;
  issuerName: string | null;
  ocrStatus: string;
  ocrConfidence: string | null;
  databaseResult: string | null;
  blockchainResult: string | null;
  reason: string | null;
  error: string | null;
  processedAt: string | null;
  processingDurationMs: number | null;
}

export interface BulkVerificationJob {
  id: number;
  totalCount: number;
  processedCount: number;
  verifiedCount: number;
  invalidCount: number;
  inconclusiveCount: number;
  manualReviewCount: number;
  notFoundCount: number;
  revokedCount: number;
  expiredCount: number;
  status: "queued" | "processing" | "completed" | "completed_with_errors" | "failed";
  originalFilename: string;
  createdAt: string;
  completedAt: string | null;
  processingStartedAt: string | null;
  failureMessage: string | null;
  items?: BulkVerificationItem[];
}

export async function createBulkVerificationJob(
  token: string,
  pdf: File,
): Promise<BulkVerificationJob & { items: BulkVerificationItem[] }> {
  const form = new FormData();
  form.set("file", pdf);
  const response = await fetch(`${apiBaseUrl}/verification/bulk`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const body = await parseResponse(response);
  const data = getData(body);
  if (!data.job) throw new Error("The bulk verification service returned an invalid job.");
  return {
    ...(data.job as unknown as BulkVerificationJob),
    items: (data.items as unknown as BulkVerificationItem[]) ?? [],
  };
}

export async function listBulkVerificationJobs(
  token: string,
): Promise<BulkVerificationJob[]> {
  const data = getData(await certificateRequest("/verification/bulk", token));
  if (!Array.isArray(data.jobs)) throw new Error("The bulk verification service returned an invalid history.");
  return data.jobs as BulkVerificationJob[];
}

export async function getBulkVerificationJob(
  token: string,
  jobId: number,
): Promise<BulkVerificationJob & { items: BulkVerificationItem[] }> {
  const data = getData(await certificateRequest(`/verification/bulk/${jobId}`, token));
  if (!data.job) throw new Error("The bulk verification service returned an invalid job.");
  const job = data.job as unknown as BulkVerificationJob;
  const items = data.items as unknown as BulkVerificationItem[];
  return { ...job, items };
}

export async function retryBulkVerificationJob(
  token: string,
  jobId: number,
): Promise<void> {
  await certificateRequest(`/verification/bulk/${jobId}/retry`, token, { method: "POST" });
}

export async function downloadBulkVerificationReport(
  token: string,
  jobId: number,
  format: "csv" | "pdf",
): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(`${apiBaseUrl}/verification/bulk/${jobId}/report.${format}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) await parseResponse(response);
  const filename =
    /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ??
    `CertifyVault_Bulk_Verification_${format === "pdf" ? "Report" : "Data"}_Job_${jobId}_${new Date().toISOString().slice(0, 10)}.${format}`;
  return { blob: await response.blob(), filename };
}
