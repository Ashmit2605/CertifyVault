import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  Bookmark,
  BookmarkCheck,
  Download,
  Eye,
  FileText,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import ActivityChart from "./ActivityChart";
import DetailedReportModal from "./DetailedReportModal";
import StatsBar from "./StatsBar";
import {
  getVerificationReportDetailApi,
  getVerifierDashboardApi,
  listVerifierReportsApi,
  toggleSaveReportApi,
  type SavedVerificationReportDetail,
  type SavedVerificationReportSummary,
  type VerifierDashboardResponse,
} from "../../utils/documentVerificationApi";

function outcomeClasses(outcome: string): string {
  if (outcome === "VERIFIED_AUTHENTIC") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (outcome === "VERIFIED_TAMPERED") return "bg-rose-50 text-rose-700 border-rose-200";
  return "bg-amber-50 text-amber-800 border-amber-200";
}

export default function VerifierReportsPage() {
  const { getToken } = useAuth();
  const [dashboard, setDashboard] = useState<VerifierDashboardResponse | null>(null);
  const [reports, setReports] = useState<SavedVerificationReportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [recipientFilter, setRecipientFilter] = useState("all");
  const [savedOnly, setSavedOnly] = useState(false);
  const [detail, setDetail] = useState<SavedVerificationReportDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your session expired. Please sign in again.");
      const [dash, list] = await Promise.all([
        getVerifierDashboardApi(token),
        listVerifierReportsApi(token, { pageSize: 100 }),
      ]);
      setDashboard(dash);
      setReports(list.reports);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load verification reports.");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((r) => {
      if (savedOnly && !r.isSaved) return false;
      if (statusFilter !== "all" && r.uiStatus !== statusFilter) return false;
      if (recipientFilter !== "all" && r.sentTo !== recipientFilter) return false;
      if (!q) return true;
      return `${r.reportRef} ${r.certificateId ?? ""} ${r.certificateTitle ?? ""} ${r.studentName ?? ""} ${r.institutionName ?? ""} ${r.verifierNote ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [reports, search, statusFilter, recipientFilter, savedOnly]);

  const openDetail = async (reportId: number) => {
    setDetailLoading(true);
    setDetail(null);
    try {
      const token = await getToken();
      if (!token) return;
      setDetail(await getVerificationReportDetailApi(token, reportId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load detailed report.");
    } finally {
      setDetailLoading(false);
    }
  };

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

  const stats = dashboard?.stats ?? { total: 0, verified: 0, review: 0, failed: 0 };
  const outcomes = [
    { label: "Verified Authentic", value: stats.verified, color: "#16A34A" },
    { label: "Needs Review / Unverified", value: stats.review, color: "#D97706" },
    { label: "Tampered / Failed", value: stats.failed, color: "#DC2626" },
  ];

  const exportCsv = () => {
    const header = [
      "Report Ref",
      "Certificate ID",
      "Title",
      "Student",
      "Institution",
      "Mode",
      "Outcome",
      "Authenticity Score",
      "Risk Score",
      "Shared With",
      "Issuer Status",
      "Bookmarked",
      "Note",
      "Created At",
    ];
    const rows = filteredReports.map((item) => [
      item.reportRef,
      item.certificateId ?? "",
      item.certificateTitle ?? "",
      item.studentName ?? "",
      item.institutionName ?? "",
      item.verificationMode,
      item.overallOutcome,
      item.authenticityScore ?? "",
      item.riskScore ?? "",
      item.sentTo,
      item.issuerStatus,
      item.isSaved ? "Yes" : "No",
      item.verifierNote ?? "",
      item.createdAt,
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "certifyvault-detailed-verification-reports.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-brand">
            <FileText size={18} />
            <span className="text-xs font-bold uppercase tracking-[0.16em]">Reports</span>
          </div>
          <h1 className="text-2xl font-extrabold text-navy">Verification reports</h1>
          <p className="mt-1 text-sm text-[#6B7BA6]">
            Analytics and detailed history of every saved and shared verification report.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E2E6F0] bg-white px-3.5 py-2.5 text-sm font-bold text-navy transition-colors hover:bg-[#F0F2F8]"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={filteredReports.length === 0}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E2E6F0] bg-white px-4 py-2.5 text-sm font-bold text-navy transition-colors hover:bg-[#F0F2F8] disabled:opacity-50"
          >
            <Download size={16} />
            Export CSV
          </button>
        </div>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      {loading && !dashboard ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-7 w-7 animate-spin text-brand" />
        </div>
      ) : (
        <>
          <StatsBar stats={stats} />

          <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
            <ActivityChart data={dashboard?.activity ?? []} />
            <section className="rounded-3xl border border-[#E2E6F0] bg-white p-5">
              <h2 className="font-bold text-navy">Outcome breakdown</h2>
              <p className="mt-1 text-xs text-[#6B7BA6]">
                Based on {stats.total} saved verification report{stats.total === 1 ? "" : "s"}
              </p>
              <div className="mt-6 space-y-5">
                {outcomes.map((outcome) => {
                  const percentage = stats.total
                    ? Math.round((outcome.value / stats.total) * 100)
                    : 0;
                  return (
                    <div key={outcome.label}>
                      <div className="mb-2 flex items-center justify-between text-sm">
                        <span className="font-semibold text-navy">{outcome.label}</span>
                        <span className="font-bold text-navy">
                          {outcome.value}{" "}
                          <span className="font-medium text-[#6B7BA6]">({percentage}%)</span>
                        </span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-[#F0F2F8]">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${percentage}%`, background: outcome.color }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Detailed History Table */}
          <section className="overflow-hidden rounded-3xl border border-[#E2E6F0] bg-white">
            <div className="space-y-3 border-b border-[#E8ECF4] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-navy">
                    Detailed Report History ({filteredReports.length})
                  </h2>
                  <p className="text-xs text-[#6B7BA6]">
                    Click any report’s view icon to inspect scores, OCR field comparisons, QR, academic consistency, and forensic checks.
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE3F0] bg-[#F7F8FC] px-3 py-1.5 text-xs font-bold text-navy">
                  <input
                    type="checkbox"
                    checked={savedOnly}
                    onChange={(e) => setSavedOnly(e.target.checked)}
                    className="h-3.5 w-3.5 rounded text-brand"
                  />
                  Bookmarked only
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="relative min-w-[220px] flex-1">
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8993B4]" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search report ref, certificate ID, student, institution, note…"
                    className="w-full rounded-xl border border-[#DCE3F0] py-2 pl-9 pr-3 text-sm text-navy outline-none focus:border-brand"
                  />
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="rounded-xl border border-[#DCE3F0] bg-white px-3 py-2 text-xs font-bold text-navy outline-none focus:border-brand"
                >
                  <option value="all">All outcomes</option>
                  <option value="verified">Verified</option>
                  <option value="review">Needs review / Unverified</option>
                  <option value="failed">Tampered / Failed</option>
                </select>
                <select
                  value={recipientFilter}
                  onChange={(e) => setRecipientFilter(e.target.value)}
                  className="rounded-xl border border-[#DCE3F0] bg-white px-3 py-2 text-xs font-bold text-navy outline-none focus:border-brand"
                >
                  <option value="all">All sharing</option>
                  <option value="none">Private (Save only)</option>
                  <option value="holder">Sent to Holder</option>
                  <option value="issuer">Sent to Issuer</option>
                  <option value="both">Sent to Both</option>
                </select>
              </div>
            </div>

            {filteredReports.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <FileText size={28} className="mx-auto text-[#9AA6C4]" />
                <p className="mt-3 text-sm font-bold text-navy">No matching verification reports</p>
                <p className="mt-1 text-xs text-[#6B7BA6]">
                  {reports.length === 0
                    ? "Run a verification and save/share the report to build your audit history."
                    : "Try clearing your search or filters."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] text-left text-sm">
                  <thead className="bg-[#F7F8FC] text-xs font-bold uppercase text-[#8993B4]">
                    <tr>
                      <th className="px-4 py-3">Report Ref / Mode</th>
                      <th className="px-4 py-3">Certificate</th>
                      <th className="px-4 py-3">Student / Institution</th>
                      <th className="px-4 py-3">Outcome</th>
                      <th className="px-4 py-3">Auth / Risk</th>
                      <th className="px-4 py-3">Shared With</th>
                      <th className="px-4 py-3">Verified On</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F2F8]">
                    {filteredReports.map((r) => (
                      <tr key={r.id} className="hover:bg-[#F7F8FC]/60">
                        <td className="px-4 py-3">
                          <p className="font-mono text-xs font-bold text-navy">{r.reportRef}</p>
                          <p className="text-[11px] capitalize text-[#8993B4]">
                            {r.verificationMode.replaceAll("_", " ")}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-xs font-semibold text-navy">{r.certificateTitle ?? "Certificate"}</p>
                          <p className="font-mono text-[11px] text-[#6B7BA6]">{r.certificateId ?? "—"}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-xs font-semibold text-navy">{r.studentName ?? "—"}</p>
                          <p className="text-[11px] text-[#6B7BA6]">{r.institutionName ?? "—"}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${outcomeClasses(r.overallOutcome)}`}>
                            {r.overallOutcome.replaceAll("_", " ")}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs font-bold tabular-nums text-navy">
                          {r.authenticityScore !== null ? `${r.authenticityScore}` : "—"} /{" "}
                          <span className="text-[#6B7BA6]">{r.riskScore !== null ? `${r.riskScore}` : "—"}</span>
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold capitalize text-[#6B7BA6]">
                          {r.sentTo === "none" ? "Private" : r.sentTo}
                        </td>
                        <td className="px-4 py-3 text-xs text-[#6B7BA6]">
                          {new Date(r.createdAt).toLocaleString()}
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
                              className="inline-flex items-center gap-1 rounded-lg bg-[#EAF1FF] px-2.5 py-1.5 text-xs font-bold text-brand hover:bg-blue-100"
                            >
                              <Eye size={14} /> View
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <DetailedReportModal
        detail={detail}
        loading={detailLoading}
        onClose={() => {
          setDetail(null);
          setDetailLoading(false);
        }}
      />
    </div>
  );
}
