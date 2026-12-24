import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Link } from "react-router-dom";
import { Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import StatsBar from "./StatsBar";
import ActivityChart from "./ActivityChart";
import RecentVerifications from "./RecentVerifications";
import {
  getVerifierDashboardApi,
  type SavedVerificationReportSummary,
  type VerifierDashboardResponse,
} from "../../utils/documentVerificationApi";
import type { VerificationHistoryItem } from "../../types/verifier";

function toHistoryItem(r: SavedVerificationReportSummary): VerificationHistoryItem {
  return {
    id: String(r.id),
    certificateId: r.certificateId ?? r.reportRef,
    certificateType: r.certificateTitle ?? r.overallOutcome.replaceAll("_", " "),
    holderName: r.studentName ?? "—",
    institution: r.institutionName ?? "—",
    status: r.uiStatus,
    trustScore: r.authenticityScore ?? 0,
    verifiedAt: new Date(r.createdAt).toLocaleDateString(),
    method:
      r.verificationMode === "ocr_document"
        ? "upload"
        : r.verificationMode === "qr_signed"
          ? "qr"
          : "id",
  };
}

export default function VerifierDashboardPage() {
  const { getToken } = useAuth();
  const [data, setData] = useState<VerifierDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Your session expired. Please sign in again.");
      setData(await getVerifierDashboardApi(token));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load dashboard.");
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-navy">Verifier Dashboard</h1>
          <p className="mt-1 text-sm text-[#6B7BA6]">
            Live overview of your saved and shared certificate verification activity.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-[#DCE3F0] bg-white px-3.5 py-2 text-xs font-bold text-navy hover:bg-[#F5F8FF] disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
          <Link
            to="/verifierdashboard/verify"
            className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
          >
            <ShieldCheck size={14} />
            Verify certificate
          </Link>
        </div>
      </header>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      {loading && !data ? (
        <div className="flex justify-center py-20">
          <Loader2 className="h-7 w-7 animate-spin text-brand" />
        </div>
      ) : (
        <>
          <StatsBar
            stats={data?.stats ?? { total: 0, verified: 0, review: 0, failed: 0 }}
          />
          <div className="grid gap-6 xl:grid-cols-2">
            <ActivityChart data={data?.activity ?? []} />
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-sm text-navy">Recent saved reports</h2>
                <Link
                  to="/verifierdashboard/history"
                  className="text-xs font-bold text-brand hover:underline"
                >
                  View all
                </Link>
              </div>
              <RecentVerifications
                items={(data?.recent ?? []).map(toHistoryItem)}
                limit={5}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

