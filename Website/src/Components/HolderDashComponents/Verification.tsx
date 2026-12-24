import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  Check,
  Clock,
  Eye,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import PageContainer from "./PageContainer";
import DetailedReportModal from "../VerifierDashComponents/DetailedReportModal";
import {
  getVerificationReportDetailApi,
  listHolderVerificationReportsApi,
  type SavedVerificationReportDetail,
  type SavedVerificationReportSummary,
} from "../../utils/documentVerificationApi";

function badgeClasses(outcome: string): string {
  if (outcome === "VERIFIED_AUTHENTIC") {
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
  if (outcome === "VERIFIED_TAMPERED") {
    return "bg-rose-50 text-rose-700 border-rose-200";
  }
  return "bg-amber-50 text-amber-800 border-amber-200";
}

function outcomeIcon(outcome: string) {
  if (outcome === "VERIFIED_AUTHENTIC") {
    return <Check className="h-4 w-4 text-emerald-600" />;
  }
  if (outcome === "VERIFIED_TAMPERED") {
    return <ShieldAlert className="h-4 w-4 text-rose-600" />;
  }
  return <Clock className="h-4 w-4 text-amber-600" />;
}

export default function Verification() {
  const { getToken } = useAuth();
  const [reports, setReports] = useState<SavedVerificationReportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<SavedVerificationReportDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your session expired. Please sign in again.");
      setReports(await listHolderVerificationReportsApi(token));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not load verification reports.",
      );
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const openReport = async (reportId: number) => {
    setDetailLoading(true);
    setDetail(null);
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

  const verifiedCount = reports.filter((r) => r.uiStatus === "verified").length;
  const reviewCount = reports.filter((r) => r.uiStatus === "review").length;
  const failedCount = reports.filter((r) => r.uiStatus === "failed").length;

  return (
    <PageContainer>
      <div className="mb-8 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">
            Certificate Verification Reports
          </h1>
          <p className="mt-1 text-gray-600">
            Verification reports shared directly with you by employers and verifiers.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div className="rounded-lg border border-gray-200 bg-white p-5">
          <p className="text-sm text-gray-600">Total Reports</p>
          <p className="mt-2 text-3xl font-bold text-gray-900">{reports.length}</p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-5">
          <p className="text-sm text-emerald-700">Verified Authentic</p>
          <p className="mt-2 text-3xl font-bold text-emerald-600">{verifiedCount}</p>
        </div>
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-5">
          <p className="text-sm text-amber-700">Needs Review</p>
          <p className="mt-2 text-3xl font-bold text-amber-600">{reviewCount}</p>
        </div>
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-5">
          <p className="text-sm text-rose-700">Flagged / Tampered</p>
          <p className="mt-2 text-3xl font-bold text-rose-600">{failedCount}</p>
        </div>
      </div>

      {error && (
        <p role="alert" className="mb-6 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      <div className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
          </div>
        ) : reports.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <p className="font-semibold text-gray-900">No verification reports received yet</p>
            <p className="mt-1 text-sm text-gray-500">
              When a verifier checks one of your claimed certificates and sends the report to you, it will appear here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead className="border-b border-gray-200 bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-600">Verifier</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-600">Certificate</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-600">Received</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-600">Score</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-600">Outcome</th>
                  <th className="px-6 py-3 text-right text-xs font-semibold uppercase text-gray-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {reports.map((report) => (
                  <tr key={report.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4">
                      <p className="font-medium text-gray-900">{report.verifierName || "Verifier"}</p>
                      <p className="font-mono text-xs text-gray-500">{report.reportRef}</p>
                    </td>
                    <td className="px-6 py-4">
                      <p className="text-sm font-medium text-gray-900">
                        {report.certificateTitle ?? "Certificate"}
                      </p>
                      <p className="font-mono text-xs text-gray-500">
                        {report.certificateId ?? "—"}
                      </p>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {new Date(report.sentToHolderAt ?? report.createdAt).toLocaleString()}
                    </td>
                    <td className="px-6 py-4 text-sm font-bold text-gray-900">
                      {report.authenticityScore !== null ? `${report.authenticityScore}/100` : "—"}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${badgeClasses(
                          report.overallOutcome,
                        )}`}
                      >
                        {outcomeIcon(report.overallOutcome)}
                        {report.overallOutcome.replaceAll("_", " ")}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <button
                        type="button"
                        onClick={() => void openReport(report.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <DetailedReportModal
        detail={detail}
        loading={detailLoading}
        onClose={() => {
          setDetail(null);
          setDetailLoading(false);
        }}
      />
    </PageContainer>
  );
}
