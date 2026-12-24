import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  BadgeCheck,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FileImage,
  FileText,
  Loader2,
  MessageSquareText,
  Search,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { downloadCertificate } from "../../../utils/certificateApi";
import {
  downloadIssueAttachment,
  getIssueTypeOptions,
  getIssuerIssue,
  IssueApiError,
  listIssuerIssues,
  updateIssuerIssueStatus,
  type IssuerIssue,
  type IssuerIssueCounts,
  type IssuerIssueDetail,
} from "../../../api/issues";
import {
  ISSUER_ISSUE_STATUS_LABELS,
  ISSUE_STATUSES,
  type IssueActivity,
  type IssueAttachment as ApiIssueAttachment,
  type IssuePriority,
  type IssueStatus,
  type IssueType,
  type IssueTypeOption,
} from "../../../types/issues";

interface IssueAttachment {
  id: number;
  name: string;
  type: string;
  size: string;
  mimeType: string;
}

interface ActivityEntry {
  id: number;
  label: string;
  date: string;
  note: string | null;
}

interface CertificateIssue {
  id: number;
  referenceNo: string;
  holder: string;
  email: string;
  certificateId: string;
  credential: string;
  category: string;
  issueType: IssueType;
  description: string;
  submittedAt: string;
  status: IssueStatus;
  priority: IssuePriority;
  attachments: IssueAttachment[];
  activity: ActivityEntry[];
}

const STATUS_FILTERS = ["ALL", ...ISSUE_STATUSES] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];
const PAGE_SIZE = 8;

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(value));
}

function formatFileSize(size: number) {
  return size >= 1024 * 1024
    ? `${(size / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(size / 1024))} KB`;
}

function toIssueView(
  issue: IssuerIssue | IssuerIssueDetail,
  issueTypes: IssueTypeOption[],
): CertificateIssue {
  const isDetail = "attachments" in issue;
  const detail = isDetail ? issue as IssuerIssueDetail : null;
  return {
    id: issue.id,
    referenceNo: issue.referenceNo,
    holder: issue.holderName,
    email: issue.email,
    certificateId: issue.certificateId,
    credential: issue.credential,
    category:
      issueTypes.find((item) => item.value === issue.issueType)?.label ??
      issue.issueType,
    issueType: issue.issueType,
    description: issue.description,
    submittedAt: formatDate(issue.submittedAt),
    status: issue.status,
    priority: issue.priority,
    attachments: detail
      ? detail.attachments.map((attachment: ApiIssueAttachment) => ({
          id: attachment.id,
          name: attachment.fileName,
          type: attachment.mimeType.startsWith("image/") ? "Image" : "PDF document",
          size: formatFileSize(attachment.size),
          mimeType: attachment.mimeType,
        }))
      : [],
    activity: detail
      ? detail.activity.map((entry: IssueActivity) => ({
          id: entry.id,
          label: entry.label,
          date: formatDate(entry.createdAt),
          note: entry.note,
        }))
      : [],
  };
}

function statusStyles(status: IssueStatus) {
  switch (status) {
    case "NEW":
      return "bg-blue-50 text-blue-700";
    case "UNDER_REVIEW":
      return "bg-amber-50 text-amber-700";
    case "RESOLVED":
      return "bg-emerald-50 text-emerald-700";
    case "DECLINED":
      return "bg-slate-100 text-slate-600";
  }
}

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export default function IssuerIssues() {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [issues, setIssues] = useState<CertificateIssue[]>([]);
  const [counts, setCounts] = useState<IssuerIssueCounts>({
    all: 0,
    NEW: 0,
    UNDER_REVIEW: 0,
    RESOLVED: 0,
    DECLINED: 0,
  });
  const [total, setTotal] = useState(0);
  const [openId, setOpenId] = useState<number | null>(null);
  const [detail, setDetail] = useState<CertificateIssue | null>(null);
  const [issueTypes, setIssueTypes] = useState<IssueTypeOption[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [category, setCategory] = useState<IssueType | "ALL">("ALL");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [actionError, setActionError] = useState("");
  const [typeError, setTypeError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [detailRefreshKey, setDetailRefreshKey] = useState(0);
  const [downloadError, setDownloadError] = useState("");
  const [certificatePreviewUrl, setCertificatePreviewUrl] = useState<string | null>(null);
  const [certificatePreviewBusy, setCertificatePreviewBusy] = useState(false);
  const [certificatePreviewError, setCertificatePreviewError] = useState("");
  const certificatePreviewUrlRef = useRef<string | null>(null);

  const navigateToLogin = useCallback(() => {
    navigate("/app/login", {
      replace: true,
      state: { from: `${location.pathname}${location.search}` },
    });
  }, [location.pathname, location.search, navigate]);

  const clearCertificatePreview = useCallback(() => {
    if (certificatePreviewUrlRef.current) {
      URL.revokeObjectURL(certificatePreviewUrlRef.current);
      certificatePreviewUrlRef.current = null;
    }
    setCertificatePreviewUrl(null);
    setCertificatePreviewError("");
  }, []);

  useEffect(() => () => clearCertificatePreview(), [clearCertificatePreview]);

  const handleViewCertificate = useCallback(async (certificateId: string) => {
    setCertificatePreviewBusy(true);
    setCertificatePreviewError("");
    try {
      const token = await getToken();
      if (!token) {
        navigateToLogin();
        return;
      }
      const pdf = await downloadCertificate(token, certificateId);
      if (certificatePreviewUrlRef.current) {
        URL.revokeObjectURL(certificatePreviewUrlRef.current);
      }
      const url = URL.createObjectURL(pdf);
      certificatePreviewUrlRef.current = url;
      setCertificatePreviewUrl(url);
    } catch (error) {
      setCertificatePreviewError(
        error instanceof Error ? error.message : "Unable to load certificate PDF.",
      );
    } finally {
      setCertificatePreviewBusy(false);
    }
  }, [getToken, navigateToLogin]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    const loadTypes = async () => {
      setTypeError("");
      try {
        const token = await getToken();
        if (!token) {
          navigateToLogin();
          return;
        }
        const options = await getIssueTypeOptions(token);
        if (active) setIssueTypes(options);
      } catch (error) {
        if (!active) return;
        if (error instanceof IssueApiError && error.status === 401) {
          navigateToLogin();
          return;
        }
        setTypeError(error instanceof Error ? error.message : "Unable to load issue types.");
      }
    };
    void loadTypes();
    return () => {
      active = false;
    };
  }, [getToken, navigateToLogin, refreshKey]);

  useEffect(() => {
    let active = true;
    const loadIssues = async () => {
      setIsLoading(true);
      setLoadError("");
      try {
        const token = await getToken();
        if (!token) {
          navigateToLogin();
          return;
        }
        const result = await listIssuerIssues(token, {
          status: statusFilter,
          category,
          search: debouncedSearch,
          page,
          pageSize: PAGE_SIZE,
        });
        if (!active) return;
        setIssues(result.items.map((issue) => toIssueView(issue, issueTypes)));
        setCounts(result.counts);
        setTotal(result.total);
        if (page > Math.max(1, Math.ceil(result.total / PAGE_SIZE))) {
          setPage(Math.max(1, Math.ceil(result.total / PAGE_SIZE)));
        }
      } catch (error) {
        if (!active) return;
        if (error instanceof IssueApiError && error.status === 401) {
          navigateToLogin();
          return;
        }
        setLoadError(error instanceof Error ? error.message : "Unable to load issuer issues.");
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void loadIssues();
    return () => {
      active = false;
    };
  }, [category, debouncedSearch, getToken, issueTypes, navigateToLogin, page, refreshKey, statusFilter]);

  useEffect(() => {
    if (openId === null) return;
    let active = true;
    const loadDetail = async () => {
      setIsDetailLoading(true);
      setDetailError("");
      try {
        const token = await getToken();
        if (!token) {
          navigateToLogin();
          return;
        }
        const result = await getIssuerIssue(token, openId);
        if (active) setDetail(toIssueView(result, issueTypes));
      } catch (error) {
        if (!active) return;
        if (error instanceof IssueApiError && error.status === 401) {
          navigateToLogin();
          return;
        }
        setDetailError(error instanceof Error ? error.message : "Unable to load issue details.");
      } finally {
        if (active) setIsDetailLoading(false);
      }
    };
    void loadDetail();
    return () => {
      active = false;
    };
  }, [detailRefreshKey, getToken, issueTypes, navigateToLogin, openId]);

  const updateStatus = async (id: number, status: IssueStatus, note: string) => {
    setIsUpdating(true);
    setActionError("");
    try {
      const token = await getToken();
      if (!token) {
        navigateToLogin();
        return false;
      }
      const updated = await updateIssuerIssueStatus(token, id, status, note.trim() || undefined);
      setDetail(toIssueView(updated, issueTypes));
      setRefreshKey((current) => current + 1);
      return true;
    } catch (error) {
      if (error instanceof IssueApiError && error.status === 401) {
        navigateToLogin();
        return false;
      }
      setActionError(error instanceof Error ? error.message : "Unable to update this issue.");
      return false;
    } finally {
      setIsUpdating(false);
    }
  };

  const downloadAttachment = async (issueId: number, attachment: IssueAttachment) => {
    setDownloadError("");
    try {
      const token = await getToken();
      if (!token) {
        navigateToLogin();
        throw new Error("Your session has expired. Please sign in again.");
      }
      const blob = await downloadIssueAttachment(token, issueId, attachment.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = attachment.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      if (error instanceof IssueApiError && error.status === 401) {
        navigateToLogin();
      }
      setDownloadError(error instanceof Error ? error.message : "Unable to download attachment.");
      throw error;
    }
  };

  const handleClose = useCallback(() => {
    clearCertificatePreview();
    setOpenId(null);
  }, [clearCertificatePreview]);
  const handleOpen = useCallback((id: number) => {
    clearCertificatePreview();
    setDetailError("");
    setActionError("");
    setDownloadError("");
    setOpenId(id);
  }, [clearCertificatePreview]);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const openSummary = issues.find((issue) => issue.id === openId) ?? null;
  const openIssue = detail?.id === openId ? detail : openSummary;
  const pageError = loadError || typeError;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-brand">
            <MessageSquareText size={15} />
            Holder support
          </div>
          <h1 className="text-2xl font-extrabold text-navy sm:text-3xl">Issues raised</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-slate-500">
            Review certificate corrections and requests submitted by your credential holders.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start rounded-xl border border-[#E2E6F0] bg-white px-3.5 py-2.5 text-sm font-medium text-slate-600 shadow-sm sm:self-auto">
          <ShieldCheck size={17} className="text-emerald-600" />
          Issuer review queue
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Issue summary">
        <SummaryCard label="Total issues" value={counts.all} icon={MessageSquareText} tone="blue" />
        <SummaryCard label="New requests" value={counts.NEW} icon={AlertCircle} tone="amber" />
        <SummaryCard label="Under review" value={counts.UNDER_REVIEW} icon={Clock3} tone="violet" />
        <SummaryCard label="Resolved" value={counts.RESOLVED} icon={BadgeCheck} tone="green" />
      </section>

      {pageError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <span>{pageError}</span>
          <button
            type="button"
            onClick={() => setRefreshKey((current) => current + 1)}
            className="font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </div>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="space-y-4 border-b border-slate-100 p-4 sm:p-5">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter issues by status">
            {STATUS_FILTERS.map((filter) => (
              <button
                key={filter}
                type="button"
                role="tab"
                aria-selected={statusFilter === filter}
                onClick={() => {
                  setStatusFilter(filter);
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                  statusFilter === filter
                    ? "bg-brand text-white shadow-sm"
                    : "text-slate-500 hover:bg-slate-50 hover:text-navy"
                }`}
              >
                {filter === "ALL" ? "All issues" : ISSUER_ISSUE_STATUS_LABELS[filter]}
                {` (${filter === "ALL" ? counts.all : counts[filter]})`}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative block flex-1">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search holder, email, certificate or issue ID"
                aria-label="Search issues"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-navy outline-none transition focus:border-brand/50 focus:ring-2 focus:ring-brand/10"
              />
            </label>
            <select
              value={category}
              onChange={(event) => {
                setCategory(event.target.value as IssueType | "ALL");
                setPage(1);
              }}
              aria-label="Filter by category"
              className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-600 outline-none focus:border-brand/50 focus:ring-2 focus:ring-brand/10 sm:w-56"
            >
              <option value="ALL">All categories</option>
              {issueTypes.map((item) => (
                <option key={item.value} value={item.value}>{item.label}</option>
              ))}
            </select>
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-3 p-5" aria-label="Loading issues" aria-busy="true">
            {Array.from({ length: 5 }, (_, index) => (
              <div key={index} className="h-14 animate-pulse rounded-lg bg-slate-50" />
            ))}
          </div>
        ) : issues.length === 0 ? (
          <div className="px-5 py-16 text-center">
            <Search size={24} className="mx-auto text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-navy">
              {pageError ? "Unable to load issues" : "No matching issues"}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {pageError ? "Retry to load the issuer queue." : "Try another search, category or status."}
            </p>
            {pageError && (
              <button
                type="button"
                onClick={() => setRefreshKey((current) => current + 1)}
                className="mt-3 text-xs font-bold text-brand underline"
              >
                Retry
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/80 text-xs font-semibold text-slate-400">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Issue</th>
                    <th className="px-3 py-3 font-semibold">Holder</th>
                    <th className="px-3 py-3 font-semibold">Certificate</th>
                    <th className="px-3 py-3 font-semibold">Category</th>
                    <th className="px-3 py-3 font-semibold">Submitted</th>
                    <th className="px-3 py-3 font-semibold">Status</th>
                    <th className="w-10 px-3 py-3" aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {issues.map((issue) => (
                    <tr
                      key={issue.id}
                      onClick={() => handleOpen(issue.id)}
                      className="cursor-pointer border-t border-slate-100 transition-colors hover:bg-slate-50/80"
                    >
                      <td className="px-5 py-3.5 align-middle">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            handleOpen(issue.id);
                          }}
                          className="text-xs font-bold text-navy hover:text-brand focus:outline-none focus-visible:underline"
                        >
                          {issue.referenceNo}
                        </button>
                        {issue.priority === "HIGH" && (
                          <span className="ml-2 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-600">
                            Priority
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-light text-[11px] font-bold text-brand">
                            {initials(issue.holder)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-navy">{issue.holder}</p>
                            <p className="truncate text-xs text-slate-400">{issue.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        <p className="max-w-[200px] truncate text-slate-600">{issue.credential}</p>
                        <p className="font-mono text-xs text-slate-400">{issue.certificateId}</p>
                      </td>
                      <td className="px-3 py-3.5 text-slate-600">{issue.category}</td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-slate-500">{issue.submittedAt}</td>
                      <td className="px-3 py-3.5">
                        <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${statusStyles(issue.status)}`}>
                          {ISSUER_ISSUE_STATUS_LABELS[issue.status]}
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-slate-300">
                        <ChevronRight size={16} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-slate-100 md:hidden">
              {issues.map((issue) => (
                <li key={issue.id}>
                  <button
                    type="button"
                    onClick={() => handleOpen(issue.id)}
                    className="w-full px-4 py-4 text-left transition-colors hover:bg-slate-50/80"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-navy">{issue.holder}</p>
                        <p className="mt-0.5 truncate text-xs text-slate-500">{issue.category}</p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${statusStyles(issue.status)}`}>
                        {ISSUER_ISSUE_STATUS_LABELS[issue.status]}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-mono">{issue.referenceNo} · {issue.certificateId}</span>
                      <span>{issue.submittedAt}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500 sm:px-5">
              <span>
                Showing {total === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, total)} of{" "}
                {total}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Previous page"
                  onClick={() => setPage(currentPage - 1)}
                  disabled={currentPage === 1}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft size={15} />
                </button>
                <span className="px-2 font-semibold text-navy">
                  {currentPage} / {pageCount}
                </span>
                <button
                  type="button"
                  aria-label="Next page"
                  onClick={() => setPage(currentPage + 1)}
                  disabled={currentPage === pageCount}
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <p className="text-center text-xs text-slate-400">
        Review holder-submitted details and supporting documents before changing certificate records.
      </p>

      {openIssue && (
        <IssueModal
          key={openIssue.id}
          issue={openIssue}
          onClose={handleClose}
          isLoading={isDetailLoading}
          detailError={detailError}
          actionError={actionError}
          onRetryDetails={() => setDetailRefreshKey((current) => current + 1)}
          isUpdating={isUpdating}
          downloadError={downloadError}
          onStatusChange={(status, note) => updateStatus(openIssue.id, status, note)}
          onDownload={(attachment) => downloadAttachment(openIssue.id, attachment)}
          certificatePreviewUrl={certificatePreviewUrl}
          certificatePreviewBusy={certificatePreviewBusy}
          certificatePreviewError={certificatePreviewError}
          onViewCertificate={() => { void handleViewCertificate(openIssue.certificateId); }}
          onHideCertificatePreview={clearCertificatePreview}
        />
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon: Icon,
  tone,
}: {
  label: string;
  value: number;
  icon: typeof MessageSquareText;
  tone: "blue" | "amber" | "violet" | "green";
}) {
  const colors = {
    blue: "bg-blue-50 text-blue-600",
    amber: "bg-amber-50 text-amber-600",
    violet: "bg-violet-50 text-violet-600",
    green: "bg-emerald-50 text-emerald-600",
  };

  return (
    <div className="flex items-center justify-between rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
      <div>
        <p className="text-xs font-semibold text-slate-500">{label}</p>
        <p className="mt-1 text-2xl font-extrabold tracking-tight text-navy">{value}</p>
      </div>
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${colors[tone]}`}>
        <Icon size={19} />
      </span>
    </div>
  );
}

function IssueModal({
  issue,
  onClose,
  onStatusChange,
  isLoading,
  detailError,
  actionError,
  onRetryDetails,
  isUpdating,
  downloadError,
  onDownload,
  certificatePreviewUrl,
  certificatePreviewBusy,
  certificatePreviewError,
  onViewCertificate,
  onHideCertificatePreview,
}: {
  issue: CertificateIssue;
  onClose: () => void;
  onStatusChange: (status: IssueStatus, note: string) => Promise<boolean>;
  isLoading: boolean;
  detailError: string;
  actionError: string;
  onRetryDetails: () => void;
  isUpdating: boolean;
  downloadError: string;
  onDownload: (attachment: IssueAttachment) => Promise<void>;
  certificatePreviewUrl: string | null;
  certificatePreviewBusy: boolean;
  certificatePreviewError: string;
  onViewCertificate: () => void;
  onHideCertificatePreview: () => void;
}) {
  const [note, setNote] = useState("");
  const closeRef = useRef<HTMLButtonElement>(null);
  const isClosed = issue.status === "RESOLVED" || issue.status === "DECLINED";

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const act = async (status: IssueStatus) => {
    if (await onStatusChange(status, note)) setNote("");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-navy/40 p-0 sm:items-center sm:p-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="issue-modal-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {issue.referenceNo}
              {issue.priority === "HIGH" && <span className="ml-2 normal-case text-rose-600">Priority</span>}
            </p>
            <h2 id="issue-modal-title" className="mt-1 text-lg font-extrabold text-navy sm:text-xl">
              {issue.category}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${statusStyles(issue.status)}`}>
              {ISSUER_ISSUE_STATUS_LABELS[issue.status]}
            </span>
            <button
              ref={closeRef}
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-navy"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
          {isLoading && (
            <div className="space-y-2" aria-label="Loading issue details" aria-busy="true">
              <div className="h-12 animate-pulse rounded-xl bg-slate-100" />
              <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
            </div>
          )}
          {detailError && (
            <div role="alert" className="rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
              <p>{detailError}</p>
              <button
                type="button"
                onClick={onRetryDetails}
                className="mt-2 text-xs font-bold underline underline-offset-2"
              >
                Retry details
              </button>
            </div>
          )}
          {actionError && (
            <p role="alert" className="rounded-xl bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
              {actionError}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
                <UserRound size={14} /> HOLDER
              </div>
              <p className="mt-2 text-sm font-bold text-navy">{issue.holder}</p>
              <p className="mt-0.5 break-all text-xs text-slate-500">{issue.email}</p>
            </div>
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
                <CalendarDays size={14} /> SUBMITTED
              </div>
              <p className="mt-2 text-sm font-bold text-navy">{issue.submittedAt}</p>
              <p className="mt-0.5 text-xs text-slate-500">Request reference: {issue.referenceNo}</p>
            </div>
          </div>

          <section className="rounded-xl border border-[#DCE7FF] bg-[#F7F9FF] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-brand shadow-sm">
                  <FileText size={17} />
                </span>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Related certificate</p>
                  <p className="mt-1 text-sm font-bold text-navy">{issue.credential}</p>
                  <p className="mt-1 font-mono text-xs font-semibold text-brand">{issue.certificateId}</p>
                </div>
              </div>
              {certificatePreviewUrl ? (
                <div className="flex items-center gap-3">
                  <a
                    href={certificatePreviewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
                  >
                    Open in new tab <ArrowUpRight size={13} />
                  </a>
                  <button
                    type="button"
                    onClick={onHideCertificatePreview}
                    className="text-xs font-semibold text-slate-500 hover:text-navy"
                  >
                    Hide preview
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={certificatePreviewBusy}
                  onClick={onViewCertificate}
                  className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline disabled:opacity-60"
                >
                  {certificatePreviewBusy ? (
                    <>
                      <Loader2 size={13} className="animate-spin" /> Loading…
                    </>
                  ) : (
                    <>
                      View certificate <ArrowUpRight size={13} />
                    </>
                  )}
                </button>
              )}
            </div>
            {certificatePreviewError && (
              <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {certificatePreviewError}
              </p>
            )}
            {certificatePreviewUrl && (
              <iframe
                src={certificatePreviewUrl}
                title={`Certificate ${issue.certificateId}`}
                className="mt-3 h-[420px] w-full rounded-lg border border-[#DCE7FF] bg-white"
              />
            )}
          </section>

          <section>
            <h3 className="text-sm font-bold text-navy">Holder’s description</h3>
            <p className="mt-2 rounded-xl border border-slate-100 bg-white p-4 text-sm leading-6 text-slate-600">
              {issue.description}
            </p>
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-navy">Supporting proof</h3>
              <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-500">
                {issue.attachments.length} {issue.attachments.length === 1 ? "file" : "files"}
              </span>
            </div>
            <div className="space-y-2">
              {issue.attachments.map((attachment) => {
                const isImage = attachment.type === "Image";
                const AttachmentIcon = isImage ? FileImage : FileText;
                return (
                  <div key={attachment.name} className="flex items-center gap-3 rounded-xl border border-slate-200 px-3.5 py-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        isImage ? "bg-violet-50 text-violet-600" : "bg-rose-50 text-rose-600"
                      }`}
                    >
                      <AttachmentIcon size={17} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-navy">{attachment.name}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {attachment.type} · {attachment.size}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={`Download ${attachment.name}`}
                      title={`Download ${attachment.name}`}
                      onClick={() => { void onDownload(attachment).catch(() => undefined); }}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-brand"
                    >
                      <ArrowDownToLine size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
            {downloadError && (
              <p role="alert" className="mt-2 text-xs text-rose-700">{downloadError}</p>
            )}
          </section>

          <section>
            <h3 className="text-sm font-bold text-navy">Activity</h3>
            <ol className="mt-3 space-y-3 border-l border-slate-200 pl-4">
              {issue.activity.map((entry) => (
                <li key={entry.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-brand" />
                  <p className="text-xs font-semibold text-navy">
                    {entry.label} <span className="font-normal text-slate-400">· {entry.date}</span>
                  </p>
                  {entry.note && <p className="mt-0.5 text-xs text-slate-500">Note to holder: {entry.note}</p>}
                </li>
              ))}
            </ol>
          </section>

          {!isClosed && (
            <section>
              <label htmlFor="holder-note" className="text-sm font-bold text-navy">
                Note to holder <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <textarea
                id="holder-note"
                rows={3}
                maxLength={300}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder="Explain your decision or ask for more proof..."
                className="mt-2 w-full resize-y rounded-xl border border-slate-200 px-3.5 py-3 text-sm text-navy outline-none placeholder:text-slate-400 focus:border-brand/50 focus:ring-2 focus:ring-brand/10"
              />
            </section>
          )}
        </div>

        <div className="border-t border-slate-100 bg-white px-5 py-4 sm:px-6">
          {isClosed ? (
            <div
              className={`flex items-center gap-2 rounded-xl px-3.5 py-3 text-sm font-semibold ${
                issue.status === "RESOLVED" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"
              }`}
            >
              <Check size={16} />
              This request has been {ISSUER_ISSUE_STATUS_LABELS[issue.status].toLowerCase()}.
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => { void act("UNDER_REVIEW"); }}
                className="ml-auto text-xs font-bold underline underline-offset-2"
              >
                {isUpdating ? "Saving..." : "Reopen"}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => { void act("DECLINED"); }}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              >
                {isUpdating ? "Saving..." : "Decline request"}
              </button>
              {issue.status === "NEW" && (
                <button
                  type="button"
                  disabled={isUpdating}
                  onClick={() => { void act("UNDER_REVIEW"); }}
                  className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-700 transition hover:bg-amber-100"
                >
                  <Clock3 size={15} /> {isUpdating ? "Saving..." : "Start review"}
                </button>
              )}
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => { void act("RESOLVED"); }}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700"
              >
                <Check size={15} /> {isUpdating ? "Saving..." : "Resolve issue"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}