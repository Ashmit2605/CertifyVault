import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Bookmark, BookmarkCheck, Eye, Loader2, RefreshCw, Search, X } from "lucide-react";
import {
  getVerificationReportDetailApi,
  listVerifierReportsApi,
  toggleSaveReportApi,
  type SavedVerificationReportDetail,
  type SavedVerificationReportSummary,
} from "../../utils/documentVerificationApi";

function outcomeClasses(outcome: string): string {
  if (outcome === "VERIFIED_AUTHENTIC") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (outcome === "VERIFIED_TAMPERED") return "bg-rose-50 text-rose-700 border-rose-200";
  return "bg-amber-50 text-amber-800 border-amber-200";
}

export default function VerifierHistoryPage() {
  const { getToken } = useAuth();
  const [reports, setReports] = useState<SavedVerificationReportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [detail, setDetail] = useState<SavedVerificationReportDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your session expired. Please sign in again.");
      const data = await listVerifierReportsApi(token, {
        search: search.trim() || undefined,
        status: statusFilter,
        pageSize: 100,
      });
      setReports(data.reports);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load verification history.");
    } finally {
      setLoading(false);
    }
  }, [getToken, search, statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(t);
  }, [load]);

  const toggleSave = async (report: SavedVerificationReportSummary) => {
    try {
      const token = await getToken();
      if (!token) return;
      const updated = await toggleSaveReportApi(token, report.id, !report.isSaved);
      setReports((prev) => prev.map((item) => (item.id === report.id ? updated : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update bookmark.");
    }
  };

  const openDetail = async (reportId: number) => {
    setDetailLoading(true);
    try {
      const token = await getToken();
      if (!token) return;
      setDetail(await getVerificationReportDetailApi(token, reportId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load report details.");
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-navy">Verification history</h1>
          <p className="mt-1 text-sm text-[#6B7BA6]">
            All saved and shared certificate verification reports.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-[#DCE3F0] bg-white px-3.5 py-2 text-xs font-bold text-navy hover:bg-[#F5F8FF]"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#E2E6F0] bg-white p-3.5">
        <label className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8993B4]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search report ref, certificate ID, student, institution…"
            className="w-full rounded-xl border border-[#DCE3F0] py-2 pl-9 pr-3 text-sm text-navy outline-none focus:border-brand"
          />
        </label>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-[#DCE3F0] bg-white px-3 py-2 text-sm font-semibold text-navy outline-none focus:border-brand"
        >
          <option value="all">All outcomes</option>
          <option value="verified">Verified</option>
          <option value="review">Needs review / Unverified</option>
          <option value="failed">Tampered / Failed</option>
        </select>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
        </div>
      ) : reports.length === 0 ? (
        <div className="rounded-3xl border border-[#E2E6F0] bg-white p-12 text-center">
          <p className="font-bold text-navy">No verification reports found</p>
          <p className="mt-1 text-sm text-[#6B7BA6]">
            Verify a certificate on the Verify page and click “Save &amp; Share Verification Report”.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-3xl border border-[#E2E6F0] bg-white">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="bg-[#F7F8FC] text-xs font-bold uppercase text-[#8993B4]">
              <tr>
                <th className="px-4 py-3">Report Ref</th>
                <th className="px-4 py-3">Certificate</th>
                <th className="px-4 py-3">Student / Institution</th>
                <th className="px-4 py-3">Outcome</th>
                <th className="px-4 py-3">Score</th>
                <th className="px-4 py-3">Shared With</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F2F8]">
              {reports.map((r) => (
                <tr key={r.id} className="hover:bg-[#F7F8FC]/60">
                  <td className="px-4 py-3 font-mono text-xs font-bold text-navy">{r.reportRef}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-navy">{r.certificateTitle ?? "Certificate"}</p>
                    <p className="font-mono text-xs text-[#6B7BA6]">{r.certificateId ?? "—"}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-navy">{r.studentName ?? "—"}</p>
                    <p className="text-xs text-[#6B7BA6]">{r.institutionName ?? "—"}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${outcomeClasses(r.overallOutcome)}`}>
                      {r.overallOutcome.replaceAll("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-bold text-navy">
                    {r.authenticityScore !== null ? `${r.authenticityScore}/100` : "—"}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold capitalize text-[#6B7BA6]">
                    {r.sentTo === "none" ? "Private" : r.sentTo}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#6B7BA6]">
                    {new Date(r.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void toggleSave(r)}
                        aria-label={r.isSaved ? "Remove bookmark" : "Bookmark report"}
                        className="rounded-lg border border-[#DCE3F0] p-1.5 text-[#6B7BA6] hover:bg-[#F0F2F8] hover:text-brand"
                      >
                        {r.isSaved ? <BookmarkCheck size={15} className="text-brand" /> : <Bookmark size={15} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void openDetail(r.id)}
                        className="rounded-lg border border-[#DCE3F0] p-1.5 text-[#6B7BA6] hover:bg-[#F0F2F8] hover:text-navy"
                        aria-label="View report"
                      >
                        <Eye size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(detail || detailLoading) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/40 p-4 backdrop-blur-sm">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#E8ECF4] pb-3">
              <div>
                <p className="font-mono text-xs font-bold text-brand">{detail?.reportRef ?? "Loading…"}</p>
                <h2 className="mt-1 text-lg font-extrabold text-navy">
                  {detail?.certificateTitle ?? "Verification report detail"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="rounded-lg p-1.5 text-[#6B7BA6] hover:bg-[#F0F2F8]"
              >
                <X size={18} />
              </button>
            </div>
            {detailLoading && !detail ? (
              <div className="flex justify-center py-10">
                <Loader2 className="h-6 w-6 animate-spin text-brand" />
              </div>
            ) : detail && (
              <div className="mt-4 space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-[#F7F8FC] p-3">
                    <span className="text-[#8993B4]">Outcome</span>
                    <p className="mt-1 font-bold text-navy">{detail.overallOutcome.replaceAll("_", " ")}</p>
                  </div>
                  <div className="rounded-xl bg-[#F7F8FC] p-3">
                    <span className="text-[#8993B4]">Authenticity / Risk</span>
                    <p className="mt-1 font-bold text-navy">
                      {detail.authenticityScore ?? "—"} / {detail.riskScore ?? "—"}
                    </p>
                  </div>
                </div>
                {detail.verifierNote && (
                  <div className="rounded-xl border border-[#DCE3F0] bg-[#F5F8FF] p-3 text-xs text-navy">
                    <strong className="block text-[11px] uppercase text-brand">Verifier Note</strong>
                    {detail.verifierNote}
                  </div>
                )}
                <pre className="max-h-72 overflow-auto rounded-xl bg-slate-900 p-3 text-[11px] text-slate-100">
                  {JSON.stringify(detail.reportJson, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

