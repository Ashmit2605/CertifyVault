import { HOLDER_CERTIFICATES } from "./holderMockData";

export const RAISE_ISSUE_CERTIFICATES = HOLDER_CERTIFICATES.map((certificate) => ({
  id: certificate.id,
  title: certificate.title,
  issuer: certificate.issuer,
  issueDate: certificate.issued,
  status: certificate.status,
  icon: certificate.icon,
}));

export const RAISE_ISSUE_TYPES = [
  "Wrong name",
  "Wrong date",
  "Wrong course or degree",
  "Wrong grade or marks",
  "Other",
] as const;

export type RaiseIssueType = (typeof RAISE_ISSUE_TYPES)[number];

export const RAISED_ISSUE_STATUSES = [
  "Pending",
  "In review",
  "Resolved",
  "Rejected",
] as const;

export type RaisedIssueStatus = (typeof RAISED_ISSUE_STATUSES)[number];

export interface RaisedIssue {
  id: string;
  certificateName: string;
  issueType: RaiseIssueType;
  date: string;
  status: RaisedIssueStatus;
}

export const INITIAL_RAISED_ISSUES: RaisedIssue[] = [
  {
    id: "issue-1",
    certificateName: "B.E. Computer Engineering",
    issueType: "Wrong date",
    date: "Dec 12, 2026",
    status: "Pending",
  },
  {
    id: "issue-2",
    certificateName: "Data Structures & Algorithms",
    issueType: "Wrong grade or marks",
    date: "Dec 8, 2026",
    status: "In review",
  },
  {
    id: "issue-3",
    certificateName: "Internship Certificate",
    issueType: "Wrong name",
    date: "Nov 24, 2026",
    status: "Resolved",
  },
  {
    id: "issue-4",
    certificateName: "Cloud Computing Fundamentals",
    issueType: "Other",
    date: "Nov 10, 2026",
    status: "Rejected",
  },
];
