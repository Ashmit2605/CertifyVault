import { useAuth } from "@clerk/clerk-react";
import { useEffect, useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, CircleX, FileCheck2 } from "lucide-react";
import AdminPageState from "./AdminPageState";
import {
  formatAdminDate,
  getAdminBlockchainSnapshot,
  type AdminBlockchainSnapshot,
} from "../../utils/adminDashboardApi";

const statDefinitions = [
  { key: "confirmed", label: "Confirmed", icon: CheckCircle2, tone: "emerald" },
  { key: "pending", label: "Pending", icon: CircleDashed, tone: "amber" },
  { key: "failed", label: "Failed", icon: CircleX, tone: "rose" },
  { key: "notSubmitted", label: "Not submitted", icon: FileCheck2, tone: "sky" },
] as const;

const toneClasses: Record<string, string> = {
  emerald: "bg-emerald-100 text-emerald-700",
  amber: "bg-amber-100 text-amber-700",
  rose: "bg-rose-100 text-rose-700",
  sky: "bg-sky-100 text-sky-700",
};

const statusClasses: Record<string, string> = {
  confirmed: "bg-emerald-50 text-emerald-700",
  submitted: "bg-amber-50 text-amber-700",
  failed: "bg-rose-50 text-rose-700",
  not_submitted: "bg-slate-100 text-slate-700",
};

export default function AdminBlockchain() {
  const { getToken } = useAuth();
  const [data, setData] = useState<AdminBlockchainSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setError("");
      try {
        const token = await getToken();
        if (!token) throw new Error("Unable to establish a secure session.");
        const snapshot = await getAdminBlockchainSnapshot(token, page);
        if (active) setData(snapshot);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load blockchain registration data.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [getToken, page, retry]);

  if (loading || error || !data) {
    return <AdminPageState loading={loading} error={error} onRetry={() => setRetry((value) => value + 1)} />;
  }

  return (
    <div className="space-y-6" style={{ fontFamily: "'Figtree', sans-serif" }}>
      <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-200/50 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-600">Blockchain</p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Credential registration status</h2>
        <p className="mt-2 text-sm text-slate-600">Blockchain counts and recent credential registrations from the certificate records.</p>
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {statDefinitions.map(({ key, label, icon: Icon, tone }) => (
          <div key={key} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-200/50">
            <div className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${toneClasses[tone]}`}><Icon className="h-5 w-5" /></div>
            <div className="mt-5 text-3xl font-bold tracking-tight text-slate-900">{data.stats[key].toLocaleString()}</div>
            <div className="mt-1 text-sm font-medium text-slate-600">{label}</div>
          </div>
        ))}
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-200/50 sm:p-5">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">Recent registrations</h3>
          <p className="text-sm text-slate-500">Latest certificate records and their recorded chain references.</p>
        </div>
        <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200">
          <table className="min-w-[720px] w-full divide-y divide-slate-200 text-left">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              <tr><th className="px-4 py-4">Certificate</th><th className="px-4 py-4">Transaction</th><th className="px-4 py-4">Block</th><th className="px-4 py-4">Status</th><th className="px-4 py-4">Updated</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white text-sm text-slate-700">
              {data.recentRegistrations.map((record) => (
                <tr key={record.id}>
                  <td className="px-4 py-4 font-mono font-medium text-slate-800">{record.certificateId}</td>
                  <td className="max-w-56 truncate px-4 py-4 font-mono text-slate-600" title={record.blockchainTxHash ?? undefined}>{record.blockchainTxHash ?? "—"}</td>
                  <td className="px-4 py-4 text-slate-600">{record.blockchainBlockNumber ?? "—"}</td>
                  <td className="px-4 py-4">
                    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusClasses[record.registrationStatus] ?? "bg-slate-100 text-slate-700"}`}>
                      {record.registrationStatus.replaceAll("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-4">{formatAdminDate(record.updatedAt)}</td>
                </tr>
              ))}
              {data.recentRegistrations.length === 0 && (
                <tr><td className="px-4 py-6 text-center text-slate-500" colSpan={5}>No credential registrations have been recorded.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-500">
            {data.pagination.total === 0
              ? "No registrations"
              : `Showing ${(data.pagination.page - 1) * data.pagination.pageSize + 1}–${(data.pagination.page - 1) * data.pagination.pageSize + data.recentRegistrations.length} of ${data.pagination.total} registrations`}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage(data.pagination.page - 1)}
              disabled={data.pagination.page <= 1}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ChevronLeft className="h-4 w-4" /> Previous
            </button>
            <span className="min-w-20 text-center text-sm text-slate-600">
              Page {data.pagination.page} of {Math.max(data.pagination.totalPages, 1)}
            </span>
            <button
              type="button"
              onClick={() => setPage(data.pagination.page + 1)}
              disabled={data.pagination.page >= data.pagination.totalPages}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
