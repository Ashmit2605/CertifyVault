import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpRight,
  BadgeCheck,
  CalendarDays,
  Check,
  Clock3,
  FileImage,
  FileText,
  Filter,
  MessageSquareText,
  Search,
  ShieldCheck,
  UserRound,
} from "lucide-react";

type IssueStatus = "New" | "Under review" | "Resolved" | "Declined";
type IssuePriority = "High" | "Normal";

interface IssueAttachment {
  name: string;
  type: string;
  size: string;
}

interface CertificateIssue {
  id: string;
  holder: string;
  email: string;
  certificateId: string;
  credential: string;
  category: string;
  description: string;
  submittedAt: string;
  status: IssueStatus;
  priority: IssuePriority;
  attachments: IssueAttachment[];
}

const INITIAL_ISSUES: CertificateIssue[] = [
  {
    id: "ISS-2048",
    holder: "Maya Patel",
    email: "maya.patel@email.com",
    certificateId: "CV-2025-08421",
    credential: "Bachelor of Computer Science",
    category: "Incorrect information",
    description:
      "My graduation date is listed as May 2024, but I completed my degree in December 2024. The credential itself is correct; could you update the date and issue a corrected certificate?",
    submittedAt: "Dec 16, 2026",
    status: "New",
    priority: "High",
    attachments: [
      { name: "official-transcript.pdf", type: "PDF document", size: "1.8 MB" },
      { name: "student-id-front.jpg", type: "Image", size: "642 KB" },
    ],
  },
  {
    id: "ISS-2047",
    holder: "Jordan Lee",
    email: "jordan.lee@email.com",
    certificateId: "CV-2024-07193",
    credential: "Project Management Professional",
    category: "Name change",
    description:
      "I recently changed my legal name and would like the name on my certificate updated to match my current government-issued ID.",
    submittedAt: "Dec 15, 2026",
    status: "Under review",
    priority: "Normal",
    attachments: [{ name: "name-change-document.pdf", type: "PDF document", size: "934 KB" }],
  },
  {
    id: "ISS-2046",
    holder: "Aisha Rahman",
    email: "aisha.rahman@email.com",
    certificateId: "CV-2025-06380",
    credential: "Data Analytics Certificate",
    category: "Missing credential detail",
    description:
      "The certificate is missing the distinction I received. I have attached the results letter showing that I graduated with distinction.",
    submittedAt: "Dec 13, 2026",
    status: "New",
    priority: "Normal",
    attachments: [{ name: "results-letter.png", type: "Image", size: "1.1 MB" }],
  },
  {
    id: "ISS-2044",
    holder: "Noah Williams",
    email: "noah.williams@email.com",
    certificateId: "CV-2023-02814",
    credential: "Advanced First Aid",
    category: "Certificate not accessible",
    description:
      "The public verification page says this certificate is unavailable. Please check that it is still active and correctly linked to my account.",
    submittedAt: "Dec 10, 2026",
    status: "Resolved",
    priority: "Normal",
    attachments: [{ name: "verification-error.png", type: "Image", size: "388 KB" }],
  },
];

const STATUS_FILTERS = ["All issues", "New", "Under review", "Resolved", "Declined"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

function statusStyles(status: IssueStatus) {
  switch (status) {
    case "New":
      return "bg-blue-50 text-blue-700";
    case "Under review":
      return "bg-amber-50 text-amber-700";
    case "Resolved":
      return "bg-emerald-50 text-emerald-700";
    case "Declined":
      return "bg-slate-100 text-slate-600";
  }
}

export default function IssuerIssues() {
  const [issues, setIssues] = useState(INITIAL_ISSUES);
  const [selectedId, setSelectedId] = useState(INITIAL_ISSUES[0].id);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("All issues");
  const [search, setSearch] = useState("");

  const filteredIssues = useMemo(() => {
    const query = search.trim().toLowerCase();
    return issues.filter((issue) => {
      const matchesStatus = statusFilter === "All issues" || issue.status === statusFilter;
      const matchesSearch =
        !query ||
        [issue.id, issue.holder, issue.email, issue.certificateId, issue.credential, issue.category]
          .some((value) => value.toLowerCase().includes(query));
      return matchesStatus && matchesSearch;
    });
  }, [issues, search, statusFilter]);

  const selectedIssue = filteredIssues.find((issue) => issue.id === selectedId) ?? filteredIssues[0];
  const countByStatus = (status: IssueStatus) =>
    issues.filter((issue) => issue.status === status).length;

  const updateStatus = (status: IssueStatus) => {
    if (!selectedIssue) return;
    setIssues((current) =>
      current.map((issue) => issue.id === selectedIssue.id ? { ...issue, status } : issue),
    );
  };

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
        <SummaryCard label="Total issues" value={issues.length} icon={MessageSquareText} tone="blue" />
        <SummaryCard label="New requests" value={countByStatus("New")} icon={AlertCircle} tone="amber" />
        <SummaryCard label="Under review" value={countByStatus("Under review")} icon={Clock3} tone="violet" />
        <SummaryCard label="Resolved" value={countByStatus("Resolved")} icon={BadgeCheck} tone="green" />
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
        <div className="border-b border-slate-100 p-4 sm:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter issues by status">
              {STATUS_FILTERS.map((filter) => (
                <button
                  key={filter}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === filter}
                  onClick={() => setStatusFilter(filter)}
                  className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                    statusFilter === filter
                      ? "bg-brand text-white shadow-sm"
                      : "text-slate-500 hover:bg-slate-50 hover:text-navy"
                  }`}
                >
                  {filter}
                  {filter === "All issues" ? ` (${issues.length})` : ` (${countByStatus(filter as IssueStatus)})`}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <label className="relative block flex-1 xl:w-72 xl:flex-none">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search holder or certificate"
                  aria-label="Search issues"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-navy outline-none transition focus:border-brand/50 focus:ring-2 focus:ring-brand/10"
                />
              </label>
              <button
                type="button"
                aria-label="Filter options"
                title="Filter by status using the tabs"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 xl:hidden"
              >
                <Filter size={16} />
              </button>
            </div>
          </div>
        </div>

        <div className="grid min-h-[560px] xl:grid-cols-[minmax(300px,0.82fr)_minmax(0,1.5fr)]">
          <div className="border-b border-slate-100 xl:border-b-0 xl:border-r">
            <div className="flex items-center justify-between px-4 py-3.5 sm:px-5">
              <p className="text-sm font-bold text-navy">Requests</p>
              <span className="text-xs font-medium text-slate-400">{filteredIssues.length} shown</span>
            </div>
            {filteredIssues.length === 0 ? (
              <div className="px-5 py-14 text-center">
                <Search size={24} className="mx-auto text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-navy">No matching issues</p>
                <p className="mt-1 text-xs text-slate-400">Try another search or status filter.</p>
              </div>
            ) : (
              <div className="max-h-[650px] overflow-y-auto">
                {filteredIssues.map((issue) => (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => setSelectedId(issue.id)}
                    aria-current={selectedIssue?.id === issue.id ? "true" : undefined}
                    className={`w-full border-t border-slate-100 px-4 py-4 text-left transition-colors sm:px-5 ${
                      selectedIssue?.id === issue.id
                        ? "bg-brand-light/50 shadow-[inset_3px_0_0_#3157D5]"
                        : "hover:bg-slate-50/80"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-navy">{issue.holder}</span>
                          {issue.priority === "High" && (
                            <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-600">Priority</span>
                          )}
                        </div>
                        <p className="mt-1 truncate text-xs text-slate-500">{issue.category}</p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${statusStyles(issue.status)}`}>
                        {issue.status}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-3 text-[11px] text-slate-400">
                      <span className="truncate font-medium text-slate-500">{issue.certificateId}</span>
                      <span className="shrink-0">{issue.submittedAt}</span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs leading-5 text-slate-500">{issue.description}</p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {selectedIssue ? (
            <IssueDetails
              issue={selectedIssue}
              onStatusChange={updateStatus}
            />
          ) : (
            <div className="hidden items-center justify-center p-8 text-center xl:flex">
              <div>
                <MessageSquareText size={30} className="mx-auto text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-navy">Select an issue to review</p>
                <p className="mt-1 text-xs text-slate-400">Holder details and submitted proof will appear here.</p>
              </div>
            </div>
          )}
        </div>
      </section>

      <p className="text-center text-xs text-slate-400">
        Review holder-submitted details and supporting documents before changing certificate records.
      </p>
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

function IssueDetails({
  issue,
  onStatusChange,
}: {
  issue: CertificateIssue;
  onStatusChange: (status: IssueStatus) => void;
}) {
  return (
    <article className="min-w-0 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{issue.id}</p>
          <h2 className="mt-1 text-lg font-extrabold text-navy sm:text-xl">{issue.category}</h2>
        </div>
        <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${statusStyles(issue.status)}`}>
          {issue.status}
        </span>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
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
          <p className="mt-0.5 text-xs text-slate-500">Request reference: {issue.id}</p>
        </div>
      </div>

      <section className="mt-5 rounded-xl border border-[#DCE7FF] bg-[#F7F9FF] p-4">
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
          <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline">
            View certificate <ArrowUpRight size={13} />
          </button>
        </div>
      </section>

      <section className="mt-5">
        <div className="flex items-center gap-2">
          <MessageSquareText size={16} className="text-slate-400" />
          <h3 className="text-sm font-bold text-navy">Holder’s description</h3>
        </div>
        <p className="mt-2 rounded-xl border border-slate-100 bg-white p-4 text-sm leading-6 text-slate-600">
          {issue.description}
        </p>
      </section>

      <section className="mt-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-navy">Supporting proof</h3>
            <p className="mt-0.5 text-xs text-slate-400">Documents provided by the certificate holder</p>
          </div>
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
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${isImage ? "bg-violet-50 text-violet-600" : "bg-rose-50 text-rose-600"}`}>
                  <AttachmentIcon size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-navy">{attachment.name}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">{attachment.type} · {attachment.size}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Download ${attachment.name}`}
                  title="Attachment preview is not connected in this UI demo"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-brand"
                >
                  <ArrowDownToLine size={16} />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <div className="mt-6 border-t border-slate-100 pt-5">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck size={16} className="text-brand" />
          <h3 className="text-sm font-bold text-navy">Review decision</h3>
        </div>
        {issue.status === "Resolved" || issue.status === "Declined" ? (
          <div className={`flex items-center gap-2 rounded-xl px-3.5 py-3 text-sm font-semibold ${issue.status === "Resolved" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
            <Check size={16} />
            This request has been {issue.status.toLowerCase()}.
            <button type="button" onClick={() => onStatusChange("Under review")} className="ml-auto text-xs font-bold underline underline-offset-2">
              Reopen
            </button>
          </div>
        ) : (
          <>
            <p className="mb-3 text-xs leading-5 text-slate-500">
              Check the supporting proof against the original record before updating this request.
            </p>
            <div className="flex flex-wrap gap-2">
              {issue.status === "New" && (
                <button
                  type="button"
                  onClick={() => onStatusChange("Under review")}
                  className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-700 transition hover:bg-amber-100"
                >
                  <Clock3 size={15} /> Start review
                </button>
              )}
              <button
                type="button"
                onClick={() => onStatusChange("Resolved")}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-700"
              >
                <Check size={15} /> Resolve issue
              </button>
              <button
                type="button"
                onClick={() => onStatusChange("Declined")}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              >
                Decline request
              </button>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
