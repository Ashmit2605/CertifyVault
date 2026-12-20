import type {
  IssueActivity,
  IssueAttachment,
  IssuePriority,
  IssueStatus,
  IssueType,
  IssueTypeOption,
} from "../types/issues";
import { ISSUE_TYPE_LABELS } from "../types/issues";

const apiBaseUrl = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

export class IssueApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "IssueApiError";
    this.status = status;
  }
}

export interface IssueCertificate {
  certificateId: string;
  title: string;
  issuer: string;
  issueDate: string | null;
  status: string;
}

export interface HolderIssue {
  id: number;
  referenceNo: string;
  issueType: IssueType;
  description: string;
  status: IssueStatus;
  priority: IssuePriority;
  createdAt: string;
  certificateId: string;
  credential: string;
  latestIssuerNote: string | null;
}

export interface IssuerIssue {
  id: number;
  referenceNo: string;
  holderName: string;
  email: string;
  certificateId: string;
  credential: string;
  issueType: IssueType;
  description: string;
  submittedAt: string;
  status: IssueStatus;
  priority: IssuePriority;
}

export interface IssuerIssueDetail extends IssuerIssue {
  attachments: IssueAttachment[];
  activity: IssueActivity[];
}

export interface IssuerIssueCounts {
  all: number;
  NEW: number;
  UNDER_REVIEW: number;
  RESOLVED: number;
  DECLINED: number;
}

export interface IssuerIssueList {
  items: IssuerIssue[];
  total: number;
  page: number;
  pageSize: number;
  counts: IssuerIssueCounts;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function responseMessage(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null);
  return isRecord(body) && typeof body.message === "string"
    ? body.message
    : "The issues service could not complete this request.";
}

async function requestData<T>(
  path: string,
  token: string,
  options: RequestInit = {},
): Promise<T> {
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
    throw new IssueApiError(await responseMessage(response), response.status);
  }

  const body: unknown = await response.json().catch(() => null);
  if (!isRecord(body) || !isRecord(body.data)) {
    throw new IssueApiError(
      "The issues service returned an invalid response.",
      response.status,
    );
  }
  return body.data as T;
}

export async function getIssueTypeOptions(
  token: string,
): Promise<IssueTypeOption[]> {
  const data = await requestData<{ types?: unknown }>("/issues/types", token);
  if (!Array.isArray(data.types)) {
    throw new IssueApiError("The issue types response is invalid.", 502);
  }
  return data.types.map((item: unknown) => {
    if (
      !isRecord(item) ||
      typeof item.value !== "string" ||
      !(item.value in ISSUE_TYPE_LABELS) ||
      typeof item.label !== "string"
    ) {
      throw new IssueApiError("The issue types response is invalid.", 502);
    }
    return {
      value: item.value as IssueType,
      label: item.label,
    };
  });
}

export async function getIssueCertificates(
  token: string,
): Promise<IssueCertificate[]> {
  const data = await requestData<{ certificates?: unknown }>(
    "/certificates/mine",
    token,
  );
  if (!Array.isArray(data.certificates)) {
    throw new IssueApiError("The certificate list response is invalid.", 502);
  }
  return data.certificates as IssueCertificate[];
}

export async function getHolderIssues(token: string): Promise<HolderIssue[]> {
  const data = await requestData<{ issues?: unknown }>("/issues/mine", token);
  if (!Array.isArray(data.issues)) {
    throw new IssueApiError("The issue list response is invalid.", 502);
  }
  return data.issues as HolderIssue[];
}

export async function createHolderIssue(
  token: string,
  formData: FormData,
): Promise<HolderIssue> {
  const data = await requestData<{ issue?: unknown }>("/issues", token, {
    method: "POST",
    body: formData,
  });
  if (!isRecord(data.issue)) {
    throw new IssueApiError("The created issue response is invalid.", 502);
  }
  return data.issue as unknown as HolderIssue;
}

export async function listIssuerIssues(
  token: string,
  filters: {
    status: IssueStatus | "ALL";
    category: IssueType | "ALL";
    search: string;
    page: number;
    pageSize: number;
  },
): Promise<IssuerIssueList> {
  const query = new URLSearchParams({
    page: String(filters.page),
    pageSize: String(filters.pageSize),
  });
  if (filters.status !== "ALL") query.set("status", filters.status);
  if (filters.category !== "ALL") query.set("category", filters.category);
  if (filters.search.trim()) query.set("search", filters.search.trim());
  const data = await requestData<IssuerIssueList>(
    `/issuer/issues?${query.toString()}`,
    token,
  );
  if (!Array.isArray(data.items) || !isRecord(data.counts)) {
    throw new IssueApiError("The issuer issue list response is invalid.", 502);
  }
  return data;
}

export async function getIssuerIssue(
  token: string,
  id: number,
): Promise<IssuerIssueDetail> {
  const data = await requestData<{ issue?: unknown }>(
    `/issuer/issues/${id}`,
    token,
  );
  if (!isRecord(data.issue)) {
    throw new IssueApiError("The issue detail response is invalid.", 502);
  }
  return data.issue as unknown as IssuerIssueDetail;
}

export async function updateIssuerIssueStatus(
  token: string,
  id: number,
  status: IssueStatus,
  note?: string,
): Promise<IssuerIssueDetail> {
  const data = await requestData<{ issue?: unknown }>(
    `/issuer/issues/${id}/status`,
    token,
    {
      method: "PATCH",
      body: JSON.stringify({ status, note }),
    },
  );
  if (!isRecord(data.issue)) {
    throw new IssueApiError("The issue update response is invalid.", 502);
  }
  return data.issue as unknown as IssuerIssueDetail;
}

export async function downloadIssueAttachment(
  token: string,
  issueId: number,
  fileId: number,
): Promise<Blob> {
  const response = await fetch(
    `${apiBaseUrl}/issues/${issueId}/attachments/${fileId}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) {
    throw new IssueApiError(await responseMessage(response), response.status);
  }
  return response.blob();
}
