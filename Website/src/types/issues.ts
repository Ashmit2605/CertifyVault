export type IssueStatus =
  | "NEW"
  | "UNDER_REVIEW"
  | "RESOLVED"
  | "DECLINED";

export type IssueType =
  | "INCORRECT_INFORMATION"
  | "NAME_CHANGE"
  | "MISSING_CREDENTIAL_DETAIL"
  | "CERTIFICATE_NOT_ACCESSIBLE"
  | "OTHER";

export type IssuePriority = "HIGH" | "NORMAL";

export interface IssueTypeOption {
  value: IssueType;
  label: string;
}

export interface IssueAttachment {
  id: number;
  fileName: string;
  mimeType: string;
  size: number;
}

export interface IssueActivity {
  id: number;
  label: string;
  note: string | null;
  actorId: number;
  actorName: string;
  actorRole: string;
  createdAt: string;
}

export const ISSUE_TYPE_LABELS: Record<IssueType, string> = {
  INCORRECT_INFORMATION: "Incorrect information",
  NAME_CHANGE: "Name change",
  MISSING_CREDENTIAL_DETAIL: "Missing credential detail",
  CERTIFICATE_NOT_ACCESSIBLE: "Certificate not accessible",
  OTHER: "Other",
};

export const HOLDER_ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  NEW: "Pending",
  UNDER_REVIEW: "In review",
  RESOLVED: "Resolved",
  DECLINED: "Rejected",
};

export const ISSUER_ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  NEW: "New",
  UNDER_REVIEW: "Under review",
  RESOLVED: "Resolved",
  DECLINED: "Declined",
};

export const ISSUE_STATUSES: readonly IssueStatus[] = [
  "NEW",
  "UNDER_REVIEW",
  "RESOLVED",
  "DECLINED",
];
