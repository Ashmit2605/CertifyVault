const apiBaseUrl = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

export const ADMIN_PAGE_SIZE = 10;

export interface AdminPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AdminOverview {
  stats: {
    issuerAccounts: number;
    verifierAccounts: number;
    issuedCertificates: number;
    activeAccounts: number;
    pendingAccountReviews: number;
  };
  trends: {
    certificates: Array<{ date: string; count: number }>;
    accounts: Array<{ date: string; count: number }>;
  };
  comparison: {
    certificates: { current: number; previous: number };
    accounts: { current: number; previous: number };
  };
  recentActivity: AdminAuditLog[];
}

export interface AdminSecuritySnapshot {
  stats: {
    failedRegistrations: number;
    pendingRegistrations: number;
    revokedCertificates: number;
    inactiveAccounts: number;
  };
  failedRegistrations: Array<{
    id: number;
    certificateId: string;
    issuerName: string;
    status: string;
    registrationStatus: string;
    updatedAt: string;
  }>;
  pagination: AdminPagination;
}

export interface AdminBlockchainSnapshot {
  stats: {
    confirmed: number;
    pending: number;
    failed: number;
    notSubmitted: number;
  };
  recentRegistrations: Array<{
    id: number;
    certificateId: string;
    blockchainTxHash: string | null;
    blockchainBlockNumber: string | null;
    registrationStatus: string;
    updatedAt: string;
  }>;
  pagination: AdminPagination;
}

export interface AdminAuditLog {
  id: number;
  action: string;
  target: string | null;
  actor: string;
  actorEmail: string | null;
  createdAt: string;
  metadata: unknown;
}

export interface AdminAuditPage {
  logs: AdminAuditLog[];
  pagination: AdminPagination;
}

export interface SystemHealth {
  status: "ok" | "unavailable";
  database: "connected" | "unavailable";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readObject(value: unknown, message: string): Record<string, unknown> {
  if (!isObject(value)) throw new Error(message);
  return value;
}

function readString(value: unknown, message: string): string {
  if (typeof value !== "string") throw new Error(message);
  return value;
}

function readNumber(value: unknown, message: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(message);
  }
  return value;
}

function readNullableString(value: unknown, message: string): string | null {
  if (value !== null && typeof value !== "string") throw new Error(message);
  return value;
}

async function readJson(response: Response): Promise<unknown> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      isObject(body) && typeof body.message === "string"
        ? body.message
        : "The administrator service could not complete this request.";
    throw new Error(message);
  }
  return body;
}

async function adminRequest(
  token: string,
  path: string,
): Promise<Record<string, unknown>> {
  const response = await fetch(`${apiBaseUrl}/admin${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = readObject(
    await readJson(response),
    "The administrator service returned an invalid response.",
  );
  if (body.success !== true) {
    throw new Error("The administrator service returned an unsuccessful response.");
  }
  return readObject(
    body.data,
    "The administrator service returned invalid dashboard data.",
  );
}

function readAuditLog(value: unknown): AdminAuditLog {
  const log = readObject(value, "The administrator service returned an invalid audit log.");
  return {
    id: readNumber(log.id, "The administrator service returned an invalid audit log."),
    action: readString(log.action, "The administrator service returned an invalid audit log."),
    target: readNullableString(log.target, "The administrator service returned an invalid audit log."),
    actor: readString(log.actor, "The administrator service returned an invalid audit log."),
    actorEmail: readNullableString(log.actorEmail, "The administrator service returned an invalid audit log."),
    createdAt: readString(log.createdAt, "The administrator service returned an invalid audit log."),
    metadata: log.metadata,
  };
}

function readAuditLogs(value: unknown): AdminAuditLog[] {
  if (!Array.isArray(value)) {
    throw new Error("The administrator service returned an invalid audit log list.");
  }
  return value.map(readAuditLog);
}

function readPagination(value: unknown): AdminPagination {
  const pagination = readObject(value, "The administrator service returned invalid pagination.");
  return {
    page: readNumber(pagination.page, "Invalid pagination."),
    pageSize: readNumber(pagination.pageSize, "Invalid pagination."),
    total: readNumber(pagination.total, "Invalid pagination."),
    totalPages: readNumber(pagination.totalPages, "Invalid pagination."),
  };
}

function readTrend(value: unknown): Array<{ date: string; count: number }> {
  if (!Array.isArray(value)) {
    throw new Error("The administrator service returned an invalid trend.");
  }
  return value.map((item) => {
    const point = readObject(item, "The administrator service returned an invalid trend point.");
    return {
      date: readString(point.date, "Invalid trend point."),
      count: readNumber(point.count, "Invalid trend point."),
    };
  });
}

export async function getAdminOverview(token: string): Promise<AdminOverview> {
  const data = await adminRequest(token, "/overview");
  const stats = readObject(data.stats, "The administrator service returned invalid overview metrics.");
  const trends = readObject(data.trends, "The administrator service returned invalid trend data.");
  const comparison = readObject(data.comparison, "The administrator service returned invalid comparison data.");
  const certificateComparison = readObject(comparison.certificates, "Invalid certificate comparison data.");
  const accountComparison = readObject(comparison.accounts, "Invalid account comparison data.");
  return {
    stats: {
      issuerAccounts: readNumber(stats.issuerAccounts, "Invalid overview metrics."),
      verifierAccounts: readNumber(stats.verifierAccounts, "Invalid overview metrics."),
      issuedCertificates: readNumber(stats.issuedCertificates, "Invalid overview metrics."),
      activeAccounts: readNumber(stats.activeAccounts, "Invalid overview metrics."),
      pendingAccountReviews: readNumber(stats.pendingAccountReviews, "Invalid overview metrics."),
    },
    trends: {
      certificates: readTrend(trends.certificates),
      accounts: readTrend(trends.accounts),
    },
    comparison: {
      certificates: {
        current: readNumber(certificateComparison.current, "Invalid certificate comparison data."),
        previous: readNumber(certificateComparison.previous, "Invalid certificate comparison data."),
      },
      accounts: {
        current: readNumber(accountComparison.current, "Invalid account comparison data."),
        previous: readNumber(accountComparison.previous, "Invalid account comparison data."),
      },
    },
    recentActivity: readAuditLogs(data.recentActivity),
  };
}

export async function getAdminSecuritySnapshot(
  token: string,
  page = 1,
): Promise<AdminSecuritySnapshot> {
  const data = await adminRequest(
    token,
    `/security?page=${page}&pageSize=${ADMIN_PAGE_SIZE}`,
  );
  const stats = readObject(data.stats, "The administrator service returned invalid security metrics.");
  if (!Array.isArray(data.failedRegistrations)) {
    throw new Error("The administrator service returned an invalid integrity record list.");
  }
  return {
    stats: {
      failedRegistrations: readNumber(stats.failedRegistrations, "Invalid security metrics."),
      pendingRegistrations: readNumber(stats.pendingRegistrations, "Invalid security metrics."),
      revokedCertificates: readNumber(stats.revokedCertificates, "Invalid security metrics."),
      inactiveAccounts: readNumber(stats.inactiveAccounts, "Invalid security metrics."),
    },
    failedRegistrations: data.failedRegistrations.map((value) => {
      const record = readObject(value, "The administrator service returned an invalid integrity record.");
      return {
        id: readNumber(record.id, "Invalid integrity record."),
        certificateId: readString(record.certificateId, "Invalid integrity record."),
        issuerName: readString(record.issuerName, "Invalid integrity record."),
        status: readString(record.status, "Invalid integrity record."),
        registrationStatus: readString(record.registrationStatus, "Invalid integrity record."),
        updatedAt: readString(record.updatedAt, "Invalid integrity record."),
      };
    }),
    pagination: readPagination(data.pagination),
  };
}

export async function getAdminBlockchainSnapshot(
  token: string,
  page = 1,
): Promise<AdminBlockchainSnapshot> {
  const data = await adminRequest(
    token,
    `/blockchain?page=${page}&pageSize=${ADMIN_PAGE_SIZE}`,
  );
  const stats = readObject(data.stats, "The administrator service returned invalid blockchain metrics.");
  if (!Array.isArray(data.recentRegistrations)) {
    throw new Error("The administrator service returned an invalid registration list.");
  }
  return {
    stats: {
      confirmed: readNumber(stats.confirmed, "Invalid blockchain metrics."),
      pending: readNumber(stats.pending, "Invalid blockchain metrics."),
      failed: readNumber(stats.failed, "Invalid blockchain metrics."),
      notSubmitted: readNumber(stats.notSubmitted, "Invalid blockchain metrics."),
    },
    recentRegistrations: data.recentRegistrations.map((value) => {
      const record = readObject(value, "The administrator service returned an invalid registration.");
      return {
        id: readNumber(record.id, "Invalid blockchain registration."),
        certificateId: readString(record.certificateId, "Invalid blockchain registration."),
        blockchainTxHash: readNullableString(record.blockchainTxHash, "Invalid blockchain registration."),
        blockchainBlockNumber: readNullableString(record.blockchainBlockNumber, "Invalid blockchain registration."),
        registrationStatus: readString(record.registrationStatus, "Invalid blockchain registration."),
        updatedAt: readString(record.updatedAt, "Invalid blockchain registration."),
      };
    }),
    pagination: readPagination(data.pagination),
  };
}

export async function getAdminAuditLogs(
  token: string,
  options: { search?: string; page?: number; pageSize?: number } = {},
): Promise<AdminAuditPage> {
  const params = new URLSearchParams({
    page: String(options.page ?? 1),
    pageSize: String(options.pageSize ?? ADMIN_PAGE_SIZE),
  });
  if (options.search?.trim()) params.set("search", options.search.trim());
  const data = await adminRequest(token, `/audit-logs?${params.toString()}`);
  return {
    logs: readAuditLogs(data.logs),
    pagination: readPagination(data.pagination),
  };
}

export async function getSystemHealth(): Promise<SystemHealth> {
  const response = await fetch(`${apiBaseUrl}/health`);
  const body = await response.json().catch(() => null);
  if (!isObject(body) || !["ok", "unavailable"].includes(String(body.status)) ||
      !["connected", "unavailable"].includes(String(body.database))) {
    if (!response.ok && isObject(body) && typeof body.message === "string") {
      throw new Error(body.message);
    }
    throw new Error("The health endpoint returned an invalid response.");
  }
  return {
    status: body.status as SystemHealth["status"],
    database: body.database as SystemHealth["database"],
  };
}

export function formatAdminDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
