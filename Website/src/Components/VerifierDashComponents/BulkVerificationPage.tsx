import { useEffect, useState, type ChangeEvent } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Download, FileText, LoaderCircle, ShieldCheck } from "lucide-react";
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

export default function BulkVerificationPage() {
  const { getToken } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [pageCount, setPageCount] = useState<number | null>(null);
  const [job, setJob] = useState<(BulkVerificationJob & { items: BulkVerificationItem[] }) | null>(null);
  const [history, setHistory] = useState<BulkVerificationJob[]>([]);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);

  async function refreshHistory() {
    try {
      const token = await getToken();
      if (token) setHistory(await listBulkVerificationJobs(token));
    } catch {
      // Job polling and history load report failures in the page UI.
    }
  }

  useEffect(() => {
    void refreshHistory();
  }, []);

  useEffect(() => {
    if (!job || ["completed", "completed_with_errors", "failed"].includes(job.status)) return;
    const timer = window.setInterval(async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const latest = await getBulkVerificationJob(token, job.id);
        setJob(latest);
        if (["completed", "completed_with_errors", "failed"].includes(latest.status)) {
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

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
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
      setJob(created);
      await refreshHistory();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "The batch could not be uploaded.");
    } finally {
      setUploading(false);
    }
  }

  async function openJob(jobId: number) {
    try {
      const token = await getToken();
      if (!token) return;
      setJob(await getBulkVerificationJob(token, jobId));
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : "The batch could not be loaded.");
    }
  }

  async function download(format: "csv" | "pdf") {
    if (!job) return;
    try {
      const token = await getToken();
      if (!token) return;
      const blob = await downloadBulkVerificationReport(token, job.id, format);
      blobDownload(blob, `certifyvault-bulk-verification-${job.id}.${format}`);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "The report could not be downloaded.");
    }
  }

  async function retry() {
    if (!job) return;
    try {
      const token = await getToken();
      if (!token) return;
      await retryBulkVerificationJob(token, job.id);
      setJob(await getBulkVerificationJob(token, job.id));
    } catch (retryError) {
      setError(retryError instanceof Error ? retryError.message : "The batch could not be retried.");
    }
  }

  const progress = job?.totalCount ? job.processedCount / job.totalCount : 0;

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <header>
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-brand">Bulk verification</p>
        <h1 className="mt-2 text-2xl font-extrabold text-navy">Verify a consolidated PDF</h1>
        <p className="mt-1 max-w-3xl text-sm text-[#6B7BA6]">
          Upload one PDF with one certificate per page. The system supports up to {MAX_PAGES} pages and processes every page independently.
        </p>
      </header>

      <div className="rounded-3xl border border-[#E2E6F0] bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#DCE3F0] px-4 py-3 text-sm font-semibold text-navy">
            <FileText size={16} /> Choose consolidated PDF
            <input type="file" accept=".pdf,application/pdf" className="sr-only" onChange={(event) => void handleFile(event)} disabled={uploading} />
          </label>
          {file && (
            <p className="min-w-0 flex-1 truncate text-sm text-[#6B7BA6]">
              {file.name} · {(file.size / 1024 / 1024).toFixed(2)} MB{pageCount ? ` · ${pageCount} page${pageCount === 1 ? "" : "s"}` : ""}
            </p>
          )}
          <button type="button" onClick={() => void upload()} disabled={!file || uploading} className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">
            {uploading ? <LoaderCircle size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
            {uploading ? "Uploading…" : "Create verification job"}
          </button>
        </div>
        {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      </div>

      {job && (
        <div className="space-y-5 rounded-3xl border border-[#E2E6F0] bg-white p-5 shadow-sm sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-bold text-navy">Job #{job.id}</h2>
              <p className="mt-1 text-xs text-[#6B7BA6]">{job.originalFilename} · {job.status}</p>
            </div>
            <div className="flex gap-2">
              {job.status === "failed" && <button type="button" onClick={() => void retry()} className="rounded-xl border px-3 py-2 text-sm font-semibold">Retry</button>}
              <button type="button" onClick={() => void download("csv")} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold"><Download size={15} /> CSV</button>
              <button type="button" onClick={() => void download("pdf")} className="inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold"><Download size={15} /> PDF</button>
            </div>
          </div>
          <div>
            <div className="mb-2 flex justify-between text-xs text-[#6B7BA6]"><span>Processed {job.processedCount} of {job.totalCount}</span><span>{Math.round(progress * 100)}%</span></div>
            <progress className="h-2 w-full accent-blue-600" value={job.processedCount} max={job.totalCount} />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 lg:grid-cols-7">
            {[
              ["Verified", job.verifiedCount], ["Invalid", job.invalidCount], ["Inconclusive", job.inconclusiveCount],
              ["Manual review", job.manualReviewCount], ["Not found", job.notFoundCount], ["Revoked", job.revokedCount], ["Expired", job.expiredCount],
            ].map(([label, value]) => <div key={String(label)} className="rounded-xl bg-[#F7F8FC] p-3"><p className="text-[#8993B4]">{label}</p><p className="mt-1 text-lg font-bold text-navy">{value}</p></div>)}
          </div>
          {job.items.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-[#F7F8FC] text-xs uppercase text-[#8993B4]"><tr><th className="px-3 py-3">Page</th><th className="px-3 py-3">Holder</th><th className="px-3 py-3">Certificate</th><th className="px-3 py-3">Issuer</th><th className="px-3 py-3">OCR</th><th className="px-3 py-3">Database</th><th className="px-3 py-3">Blockchain</th><th className="px-3 py-3">Status</th></tr></thead>
                <tbody className="divide-y">{job.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-3">{item.pageNumber}</td>
                    <td className="px-3 py-3">{item.holderName ?? "—"}</td>
                    <td className="px-3 py-3">{item.certificateNumber ?? "—"}</td>
                    <td className="px-3 py-3">{item.issuerName ?? "—"}</td>
                    <td className="px-3 py-3">{item.ocrConfidence ?? "—"}</td>
                    <td className="px-3 py-3">{item.databaseResult ?? "—"}</td>
                    <td className="px-3 py-3">{item.blockchainResult ?? "—"}</td>
                    <td className="px-3 py-3"><p className="font-bold text-navy">{item.finalStatus ?? "PENDING"}</p><p className="mt-1 max-w-xs text-xs text-[#6B7BA6]">{item.reason ?? item.error ?? ""}</p></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div className="overflow-hidden rounded-3xl border border-[#E2E6F0] bg-white">
          <h2 className="border-b px-5 py-4 font-bold text-navy">Verification history</h2>
          {history.map((item) => (
            <button key={item.id} type="button" onClick={() => void openJob(item.id)} className="flex w-full items-center justify-between border-b px-5 py-4 text-left text-sm last:border-0 hover:bg-[#F7F8FC]">
              <span><b className="text-navy">#{item.id} · {item.originalFilename}</b><span className="mt-1 block text-xs text-[#6B7BA6]">{new Date(item.createdAt).toLocaleString()} · {item.processedCount}/{item.totalCount} processed</span></span>
              <span className="text-xs font-bold text-navy">{item.status}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
