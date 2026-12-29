import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import {
  AlertCircle,
  Ban,
  CalendarX2,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Clock3,
  Download,
  Eye,
  FileSearch,
  FileText,
  LoaderCircle,
  RotateCcw,
  Search,
  ShieldCheck,
  UploadCloud,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import {
  createBulkVerificationJob,
  downloadBulkVerificationReport,
  getBulkVerificationJob,
  listBulkVerificationJobs,
  retryBulkVerificationJob,
  type BulkVerificationJob,
  type BulkVerificationItem,
} from "../../utils/certificateApi";

const MAX_PAGES = 100;
const MAX_PDF_BYTES = 25 * 1024 * 1024;

function countPdfPages(buffer: ArrayBuffer): number {
  const text = new TextDecoder("latin1").decode(buffer);
  return (text.match(/\/Type\s*\/Page\b/g) ?? []).length;
}

function blobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

type JobWithItems = BulkVerificationJob & { items: BulkVerificationItem[] };
type FinalStatus = NonNullable<BulkVerificationItem["finalStatus"]>;

const TERMINAL_STATUSES = ["completed", "completed_with_errors", "failed"];

const TONES = {
  green: "border-emerald-200 bg-emerald-50 text-emerald-700",
  red: "border-rose-200 bg-rose-50 text-rose-700",
  amber: "border-amber-200 bg-amber-50 text-amber-700",
  blue: "border-sky-200 bg-sky-50 text-sky-700",
  gray: "border-slate-200 bg-slate-50 text-slate-600",
};
type Tone = keyof typeof TONES;

const RESULTS: Record<FinalStatus, { label: string; tone: Tone; icon: LucideIcon; bar: string }> = {
  VERIFIED: { label: "Verified", tone: "green", icon: CheckCircle2, bar: "bg-emerald-500" },
  INVALID: { label: "Invalid", tone: "red", icon: XCircle, bar: "bg-rose-600" },
  REVOKED: { label: "Revoked", tone: "red", icon: Ban, bar: "bg-rose-400" },
  EXPIRED: { label: "Expired", tone: "amber", icon: CalendarX2, bar: "bg-amber-600" },
  MANUAL_REVIEW: { label: "Manual review", tone: "amber", icon: Eye, bar: "bg-amber-400" },
  INCONCLUSIVE: { label: "Inconclusive", tone: "gray", icon: CircleHelp, bar: "bg-slate-500" },
  NOT_FOUND: { label: "Not found", tone: "gray", icon: FileSearch, bar: "bg-slate-300" },
};
const RESULT_KEYS = Object.keys(RESULTS) as FinalStatus[];

const JOB_STATUS: Record<BulkVerificationJob["status"], { label: string; tone: Tone }> = {
  queued: { label: "Queued", tone: "gray" },
  processing: { label: "Processing", tone: "blue" },
  completed: { label: "All verified", tone: "green" },
  // The backend uses this when any page finished with a result other than VERIFIED.
  completed_with_errors: { label: "Needs attention", tone: "amber" },
  failed: { label: "Failed", tone: "red" },
};

const CHECK_RESULTS: Record<string, { label: string; tone: Tone }> = {
  MATCH: { label: "Match", tone: "green" },
  NOT_FOUND: { label: "Not found", tone: "gray" },
  AMBIGUOUS: { label: "Ambiguous", tone: "amber" },
  CONFIRMED: { label: "Confirmed", tone: "green" },
  REVOKED: { label: "Revoked", tone: "red" },
  MISMATCH: { label: "Mismatch", tone: "red" },
  UNCONFIRMED: { label: "Unconfirmed", tone: "amber" },
  UNAVAILABLE: { label: "Unavailable", tone: "amber" },
  NOT_CHECKED: { label: "Not checked", tone: "gray" },
};

const CARD = "rounded-3xl border border-[#E2E6F0] bg-white shadow-sm";
const SECONDARY_BUTTON =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-[#DCE3F0] bg-white px-3.5 py-2 text-sm font-semibold text-navy transition hover:border-brand/40 hover:bg-[#F5F8FF] disabled:cursor-not-allowed disabled:opacity-50";

function Badge({ tone, icon: Icon, children }: { tone: Tone; icon?: LucideIcon; children: string }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold ${TONES[tone]}`}>
      {Icon && <Icon size={12} aria-hidden="true" />}
      {children}
    </span>
  );
}

function CheckBadge({ value }: { value: string | null }) {
  if (!value) return <span className="text-[#8993B4]">—</span>;
  const check = CHECK_RESULTS[value];
  return <Badge tone={check?.tone ?? "gray"}>{check?.label ?? value}</Badge>;
}

function ItemStatus({ item }: { item: BulkVerificationItem }) {
  if (item.finalStatus) {
    const result = RESULTS[item.finalStatus];
    return <Badge tone={result.tone} icon={result.icon}>{result.label}</Badge>;
  }
  if (item.status === "processing") return <Badge tone="blue" icon={LoaderCircle}>Checking</Badge>;
  if (item.status === "failed") return <Badge tone="red" icon={AlertCircle}>Failed</Badge>;
  return <Badge tone="gray" icon={Clock3}>Waiting</Badge>;
}

function formatConfidence(value: string | null): string {
  if (value === null || value.trim() === "") return "—";
  const confidence = Number(value);
  if (!Number.isFinite(confidence)) return value;
  return `${Math.round(confidence <= 1 ? confidence * 100 : confidence)}%`;
}

function isDone(item: BulkVerificationItem): boolean {
  return item.status === "completed" || item.status === "failed";
}

export default function BulkVerificationPage() {
  const { getToken } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [job, setJob] = useState<JobWithItems | null>(null);
  const [history, setHistory] = useState<BulkVerificationJob[]>([]);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [busyAction, setBusyAction] = useState<"csv" | "pdf" | "retry" | null>(null);
  const [filter, setFilter] = useState<FinalStatus | "ALL">("ALL");
  const [search, setSearch] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const hasRunningBatch = history.some((entry) => !TERMINAL_STATUSES.includes(entry.status));
  const isOpen = job !== null;

  async function refreshHistory() {
    try {
      const token = await getToken();
      if (!token) throw new Error("A valid sign-in session is required.");
      setHistory(await listBulkVerificationJobs(token));
      setHistoryError("");
    } catch (loadError) {
      setHistoryError(loadError instanceof Error ? loadError.message : "Previous batches could not be loaded.");
    } finally {
      setHistoryLoading(false);
    }
  }

  useEffect(() => {
    void refreshHistory();
  }, []);

  useEffect(() => {
    if (!job || TERMINAL_STATUSES.includes(job.status)) return;
    const timer = window.setInterval(async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const latest = await getBulkVerificationJob(token, job.id);
        // Ignore a late response if the user has opened another batch meanwhile.
        setJob((current) => (current?.id === latest.id ? latest : current));
        if (TERMINAL_STATUSES.includes(latest.status)) {
          await refreshHistory();
        }
      } catch (pollError) {
        if (
          !(pollError instanceof Error) ||
          !/Too Many Requests|429/i.test(pollError.message)
        ) {
          setError(pollError instanceof Error ? pollError.message : "Status refresh failed.");
        }
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [job?.id, job?.status]);

  // While no batch is open, keep the statuses in the list up to date.
  useEffect(() => {
    if (isOpen || !hasRunningBatch) return;
    const timer = window.setInterval(() => void refreshHistory(), 15000);
    return () => window.clearInterval(timer);
  }, [isOpen, hasRunningBatch]);

  useEffect(() => {
    if (!isOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeJob();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === dialogRef.current)) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      opener?.focus();
    };
  }, [isOpen]);

  function showJob(next: JobWithItems) {
    setJob(next);
    setFilter("ALL");
    setSearch("");
  }

  function closeJob() {
    setJob(null);
    setError("");
    void refreshHistory();
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (uploading) return;
    if (event.dataTransfer.files.length > 1) {
      setError("Choose exactly one PDF file.");
      return;
    }
    void handleFile(event.dataTransfer.files[0] ?? null);
  }

  async function handleFile(selected: File | null) {
    setError("");
    setFile(null);
    setPageCount(null);
    if (!selected) return;
    if (!selected.name.toLowerCase().endsWith(".pdf") && selected.type !== "application/pdf") {
      setError("Choose exactly one PDF file.");
      return;
    }
    if (selected.size > MAX_PDF_BYTES) {
      setError("The consolidated PDF must be no larger than 25 MB.");
      return;
    }
    const count = countPdfPages(await selected.arrayBuffer());
    if (count > 0 && count > MAX_PAGES) {
      setError(`The PDF contains ${count} pages. A batch can contain at most ${MAX_PAGES} certificates.`);
      return;
    }
    setFile(selected);
    setPageCount(count > 0 ? count : null);
  }

  async function upload() {
    if (!file) return;
    setUploading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("A valid sign-in session is required.");
      const created = await createBulkVerificationJob(token, file);
      showJob(created);
      setFile(null);
      setPageCount(null);
      await refreshHistory();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "The batch could not be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  async function openJob(jobId: number) {
    setError("");
    setOpeningId(jobId);
    try {
      const token = await getToken();
      if (!token) return;
      showJob(await getBulkVerificationJob(token, jobId));
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "The batch could not be loaded.");
    } finally {
      setOpeningId(null);
    }
  }

  async function download(format: "csv" | "pdf") {
    if (!job) return;
    setError("");
    setBusyAction(format);
    try {
      const token = await getToken();
      if (!token) throw new Error("A valid sign-in session is required.");
      const { blob, filename } = await downloadBulkVerificationReport(token, job.id, format);
      blobDownload(blob, filename);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "The report could not be downloaded.");
    } finally {
      setBusyAction(null);
    }
  }

  async function retry() {
    if (!job) return;
    setError("");
    setBusyAction("retry");
    try {
      const token = await getToken();
      if (!token) return;
      await retryBulkVerificationJob(token, job.id);
      setJob(await getBulkVerificationJob(token, job.id));
    } catch (retryError) {
      setError(retryError instanceof Error ? retryError.message : "The batch could not be retried.");
    } finally {
      setBusyAction(null);
    }
  }

  // The job's own counters are only written when the whole batch finishes, so
  // live progress comes from the individual pages.
  const items = useMemo(() => job?.items ?? [], [job]);
  const total = job ? job.totalCount || items.length : 0;
  const processed = items.length > 0 ? items.filter(isDone).length : job?.processedCount ?? 0;
  const percent = total > 0 ? Math.round((processed / total) * 100) : 0;
  const retryable = items.filter((item) => item.status === "failed" || (item.status === "completed" && item.ocrStatus === "failed")).length;
  const isRunning = job !== null && !TERMINAL_STATUSES.includes(job.status);
  const reportReady = job?.status === "completed" || job?.status === "completed_with_errors";

  const counts = useMemo(() => {
    const result = Object.fromEntries(RESULT_KEYS.map((key) => [key, 0])) as Record<FinalStatus, number>;
    for (const item of items) if (item.finalStatus) result[item.finalStatus] += 1;
    return result;
  }, [items]);

  const visibleItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter(
      (item) =>
        (filter === "ALL" || item.finalStatus === filter) &&
        (!query ||
          [item.holderName, item.certificateNumber, item.issuerName, `page ${item.pageNumber}`].some((value) =>
            value?.toLowerCase().includes(query),
          )),
    );
  }, [items, filter, search]);

  const errorBanner = error ? (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
      <AlertCircle size={18} className="mt-0.5 shrink-0" />
      <p className="min-w-0 flex-1 break-words">{error}</p>
      <button type="button" onClick={() => setError("")} aria-label="Dismiss error" className="shrink-0 rounded-md p-0.5 hover:bg-rose-100"><X size={16} /></button>
    </div>
  ) : null;

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">Bulk verification</p>
        <h1 className="mt-2 text-2xl font-extrabold text-navy sm:text-3xl">Verify a consolidated PDF</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-[#6B7BA6]">
          Upload one PDF with one certificate on each page. Every page is checked separately and gets its own result.
        </p>
      </header>

      <div className={`grid overflow-hidden lg:grid-cols-[1fr_300px] ${CARD}`}>
        <div className="p-5 sm:p-7">
          {file ? (
            <div className="flex h-full min-h-56 flex-col justify-center rounded-2xl border border-[#DCE3F0] bg-[#F5F8FF] p-5 sm:p-7">
              <div className="flex items-center gap-4">
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white text-brand shadow-sm"><FileText size={22} /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold text-navy" title={file.name}>{file.name}</p>
                  <p className="mt-0.5 text-sm text-[#6B7BA6]">
                    {(file.size / 1024 / 1024).toFixed(2)} MB
                    {pageCount ? ` · ${pageCount} page${pageCount === 1 ? "" : "s"}` : ""}
                  </p>
                </div>
                <button type="button" onClick={() => { setFile(null); setPageCount(null); }} disabled={uploading} aria-label="Remove file" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[#6B7BA6] transition hover:bg-white hover:text-rose-600 disabled:opacity-50">
                  <X size={18} />
                </button>
              </div>
              <button type="button" onClick={() => void upload()} disabled={uploading} className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand/90 disabled:opacity-60">
                {uploading ? <LoaderCircle size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                {uploading ? "Uploading…" : pageCount ? `Verify ${pageCount} certificate${pageCount === 1 ? "" : "s"}` : "Start verification"}
              </button>
            </div>
          ) : (
            <label
              onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`flex h-full min-h-56 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/10 ${
                isDragging ? "border-brand bg-blue-50/60" : "border-[#CBD5E1] bg-[#F7F8FC] hover:border-brand/60 hover:bg-[#F5F8FF]"
              }`}
            >
              <UploadCloud size={34} className="text-brand" aria-hidden="true" />
              <span className="mt-3 font-bold text-navy">{isDragging ? "Drop the PDF here" : "Drag and drop your PDF here"}</span>
              <span className="mt-1 text-sm text-[#6B7BA6]">or <span className="font-semibold text-brand">browse your files</span></span>
              <span className="mt-4 text-xs text-[#6B7BA6]">One PDF, up to 25 MB and {MAX_PAGES} pages</span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                className="sr-only"
                onChange={(event) => {
                  const selected = event.currentTarget.files?.[0] ?? null;
                  event.currentTarget.value = "";
                  void handleFile(selected);
                }}
              />
            </label>
          )}
        </div>
        <div className="border-t border-[#E8ECF4] bg-[#F7F8FC] p-5 sm:p-7 lg:border-l lg:border-t-0">
          <h2 className="text-sm font-bold text-navy">What happens to each page</h2>
          <ol className="mt-4 space-y-4">
            {[
              ["Read", "The certificate details are extracted from the page."],
              ["Match", "They are compared with the issuer's records."],
              ["Confirm", "The matching record is checked on the blockchain."],
            ].map(([title, text], index) => (
              <li key={title} className="flex gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-light text-xs font-bold text-brand">{index + 1}</span>
                <div>
                  <p className="text-sm font-semibold text-navy">{title}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#6B7BA6]">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      {!job && errorBanner}

      {job && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-6">
          <div className="absolute inset-0 bg-navy/45 backdrop-blur-sm" onClick={closeJob} aria-hidden="true" />
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="batch-title"
            tabIndex={-1}
            className="relative flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl outline-none sm:max-h-[90dvh] sm:rounded-3xl"
          >
            <div className="flex shrink-0 flex-col gap-4 border-b border-[#E8ECF4] p-5 pr-16 sm:flex-row sm:items-start sm:justify-between sm:px-7 sm:pr-20">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 id="batch-title" className="text-lg font-bold text-navy">Batch #{job.id}</h2>
                  <Badge tone={JOB_STATUS[job.status].tone}>{JOB_STATUS[job.status].label}</Badge>
                </div>
                <p className="mt-1 truncate text-sm text-[#6B7BA6]" title={job.originalFilename}>{job.originalFilename}</p>
                <p className="mt-0.5 text-xs text-[#6B7BA6]">Uploaded {new Date(job.createdAt).toLocaleString()}</p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {!isRunning && (job.status === "failed" || retryable > 0) && (
                  <button type="button" onClick={() => void retry()} disabled={busyAction !== null} className={SECONDARY_BUTTON}>
                    <RotateCcw size={15} className={busyAction === "retry" ? "animate-spin" : ""} /> {retryable > 0 ? `Retry ${retryable} page${retryable === 1 ? "" : "s"}` : "Retry"}
                  </button>
                )}
                {(["csv", "pdf"] as const).map((format) => (
                  <button key={format} type="button" onClick={() => void download(format)} disabled={busyAction !== null || !reportReady} title={reportReady ? undefined : "Available when every page has been checked"} aria-label={format === "pdf" ? "Download PDF report" : "Download CSV data"} className={SECONDARY_BUTTON}>
                    {busyAction === format ? <LoaderCircle size={15} className="animate-spin" /> : <Download size={15} />}
                    {busyAction === format ? "Preparing…" : format === "pdf" ? "PDF report" : "CSV data"}
                  </button>
                ))}
              </div>
              <button type="button" onClick={closeJob} aria-label="Close batch" className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-xl text-[#6B7BA6] transition hover:bg-[#F0F2F8] hover:text-navy sm:right-6 sm:top-6">
                <X size={20} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="space-y-6 p-5 sm:p-7">
                {errorBanner}
                {job.status === "failed" && job.failureMessage && (
                  <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{job.failureMessage}</p>
                )}

                <div>
                  <div className="mb-2 flex items-end justify-between gap-3">
                    <p className="text-sm text-[#6B7BA6]" role="status">
                      <b className="text-navy">{processed}</b> of <b className="text-navy">{total}</b> pages checked
                    </p>
                    <p className="text-sm font-bold text-navy">{percent}%</p>
                  </div>
                  <div role="progressbar" aria-label="Pages checked" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="flex h-3 gap-px overflow-hidden rounded-full bg-[#E8ECF4]">
                    {RESULT_KEYS.filter((key) => counts[key] > 0).map((key) => (
                      <div key={key} title={`${RESULTS[key].label}: ${counts[key]}`} className={`transition-all duration-500 ${RESULTS[key].bar}`} style={{ width: `${(counts[key] / total) * 100}%` }} />
                    ))}
                  </div>
                  {isRunning && (
                    <p className="mt-2.5 flex items-center gap-2 text-xs text-[#6B7BA6]">
                      <LoaderCircle size={13} className="animate-spin text-brand" />
                      Results update automatically. You can close this window and the batch will keep running.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
                  {RESULT_KEYS.map((key) => {
                    const { label, icon: Icon, tone } = RESULTS[key];
                    const count = counts[key];
                    const active = filter === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={active}
                        disabled={count === 0 && !active}
                        onClick={() => setFilter(active ? "ALL" : key)}
                        className={`rounded-2xl border p-3 text-left transition enabled:hover:shadow-sm ${count > 0 ? TONES[tone] : "border-[#E8ECF4] bg-white text-[#6B7BA6]"} ${active ? "ring-2 ring-brand ring-offset-2" : ""}`}
                      >
                        <span className="flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold"><Icon size={14} className="shrink-0" aria-hidden="true" /> {label}</span>
                        <span className={`mt-1.5 block text-2xl font-extrabold ${count > 0 ? "text-navy" : "text-[#8993B4]"}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {items.length > 0 && (
                <div className="border-t border-[#E8ECF4]">
                  <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:px-7">
                    <p className="flex-1 text-sm text-[#6B7BA6]">
                      Showing <b className="text-navy">{visibleItems.length}</b> of {items.length} pages
                      {filter !== "ALL" && (
                        <button type="button" onClick={() => setFilter("ALL")} className="ml-3 font-semibold text-brand hover:underline">Show all</button>
                      )}
                    </p>
                    <label className="relative sm:w-72">
                      <span className="sr-only">Search this batch</span>
                      <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8993B4]" />
                      <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Holder, certificate or issuer" className="w-full rounded-xl border border-[#DCE3F0] py-2.5 pl-10 pr-3 text-sm text-navy outline-none transition placeholder:text-[#8993B4] focus:border-brand focus:ring-4 focus:ring-brand/10" />
                    </label>
                  </div>

                  {visibleItems.length === 0 ? (
                    <p className="border-t border-[#E8ECF4] px-5 py-10 text-center text-sm text-[#6B7BA6]">No pages match your search or filter.</p>
                  ) : (
                    <>
                      <div className="hidden border-t border-[#E8ECF4] lg:block">
                        <table className="w-full text-left text-sm">
                          <thead className="sticky top-0 z-10 bg-[#F7F8FC] text-xs text-[#6B7BA6]">
                            <tr>
                              {["Page", "Certificate", "Issuer", "Read confidence", "Records", "Blockchain", "Result"].map((heading) => (
                                <th key={heading} scope="col" className="px-3 py-3 font-semibold first:pl-7 last:pr-7">{heading}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E8ECF4]">
                            {visibleItems.map((item) => (
                              <tr key={item.id} className="align-top transition hover:bg-[#F7F8FC]">
                                <td className="py-4 pl-7 pr-3 font-bold text-navy">{item.pageNumber}</td>
                                <td className="max-w-56 px-3 py-4">
                                  <p className="break-words font-semibold text-navy">{item.holderName ?? "—"}</p>
                                  {item.certificateNumber && <p className="mt-0.5 break-all text-xs text-[#6B7BA6]">{item.certificateNumber}</p>}
                                </td>
                                <td className="max-w-48 break-words px-3 py-4 text-[#6B7BA6]">{item.issuerName ?? "—"}</td>
                                <td className="px-3 py-4 text-navy">{formatConfidence(item.ocrConfidence)}</td>
                                <td className="px-3 py-4"><CheckBadge value={item.databaseResult} /></td>
                                <td className="px-3 py-4"><CheckBadge value={item.blockchainResult} /></td>
                                <td className="max-w-72 py-4 pl-3 pr-7">
                                  <ItemStatus item={item} />
                                  {(item.reason ?? item.error) && <p className="mt-1.5 text-xs leading-relaxed text-[#6B7BA6]">{item.reason ?? item.error}</p>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <ul className="divide-y divide-[#E8ECF4] border-t border-[#E8ECF4] lg:hidden">
                        {visibleItems.map((item) => (
                          <li key={item.id} className="p-5 sm:px-7">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[#6B7BA6]">Page {item.pageNumber}</p>
                                <p className="mt-0.5 break-words font-bold text-navy">{item.holderName ?? "Name not available"}</p>
                              </div>
                              <ItemStatus item={item} />
                            </div>
                            {(item.certificateNumber || item.issuerName) && (
                              <p className="mt-1 break-words text-xs text-[#6B7BA6]">{[item.certificateNumber, item.issuerName].filter(Boolean).join(" · ")}</p>
                            )}
                            {(item.reason ?? item.error) && <p className="mt-2 text-xs leading-relaxed text-[#6B7BA6]">{item.reason ?? item.error}</p>}
                            {isDone(item) && (
                              <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                                <div><dt className="mb-1 text-[#6B7BA6]">Confidence</dt><dd className="font-bold text-navy">{formatConfidence(item.ocrConfidence)}</dd></div>
                                <div><dt className="mb-1 text-[#6B7BA6]">Records</dt><dd><CheckBadge value={item.databaseResult} /></dd></div>
                                <div><dt className="mb-1 text-[#6B7BA6]">Blockchain</dt><dd><CheckBadge value={item.blockchainResult} /></dd></div>
                              </dl>
                            )}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      <div className={`overflow-hidden ${CARD}`}>
        <h2 className="border-b border-[#E8ECF4] px-5 py-4 font-bold text-navy sm:px-7">Previous batches</h2>
        {historyError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm text-rose-700 sm:px-7">
            <span>{historyError}</span>
            <button type="button" onClick={() => void refreshHistory()} className={SECONDARY_BUTTON}><RotateCcw size={15} /> Try again</button>
          </div>
        )}
        {historyLoading ? (
          <p className="flex items-center justify-center gap-2 px-5 py-10 text-sm text-[#6B7BA6]"><LoaderCircle size={16} className="animate-spin text-brand" /> Loading batches…</p>
        ) : history.length === 0 ? (
          !historyError && <p className="px-5 py-10 text-center text-sm text-[#6B7BA6]">No batches yet. Upload a PDF above to verify your first one.</p>
        ) : (
          <ul className="divide-y divide-[#E8ECF4]">
            {history.map((entry) => (
              <li key={entry.id}>
                <button type="button" onClick={() => void openJob(entry.id)} disabled={openingId !== null} className="flex w-full items-center gap-4 px-5 py-4 text-left transition hover:bg-[#F7F8FC] sm:px-7">
                  <span className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-light text-brand sm:grid"><FileText size={18} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-navy">{entry.originalFilename}</span>
                    <span className="mt-0.5 block text-xs text-[#6B7BA6]">
                      #{entry.id} · {new Date(entry.createdAt).toLocaleString()} · {entry.totalCount} page{entry.totalCount === 1 ? "" : "s"}
                      {TERMINAL_STATUSES.includes(entry.status) && ` · ${entry.verifiedCount} verified`}
                    </span>
                  </span>
                  <Badge tone={JOB_STATUS[entry.status].tone}>{JOB_STATUS[entry.status].label}</Badge>
                  {openingId === entry.id ? <LoaderCircle size={18} className="shrink-0 animate-spin text-brand" /> : <ChevronRight size={18} className="shrink-0 text-[#8993B4]" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
