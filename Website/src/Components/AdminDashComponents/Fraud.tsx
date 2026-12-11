import { useAuth } from "@clerk/clerk-react";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Ban,
  ChevronLeft,
  ChevronRight,
  Clock3,
  UserRoundX,
} from "lucide-react";
import AdminPageState from "./AdminPageState";
import {
  formatAdminDate,
  getAdminSecuritySnapshot,
  type AdminSecuritySnapshot,
} from "../../utils/adminDashboardApi";

const statDefinitions = [
  { key: "failedRegistrations", label: "Failed blockchain registrations", icon: AlertTriangle, tone: "rose" },
  { key: "pendingRegistrations", label: "Pending registrations", icon: Clock3, tone: "amber" },
  { key: "revokedCertificates", label: "Revoked certificates", icon: Ban, tone: "violet" },
  { key: "inactiveAccounts", label: "Inactive accounts", icon: UserRoundX, tone: "sky" },
] as const;

const toneClasses: Record<string, string> = {
  rose: "bg-rose-100 text-rose-700",
  amber: "bg-amber-100 text-amber-700",
  violet: "bg-violet-100 text-violet-700",
  sky: "bg-sky-100 text-sky-700",
};

export default function AdminFraud() {
  const { getToken } = useAuth();
  const [data, setData] = useState<AdminSecuritySnapshot | null>(null);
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
        const snapshot = await getAdminSecuritySnapshot(token, page);
        if (active) setData(snapshot);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load security records.");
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
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-200/50">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-600">Fraud & Security</p>
        <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">Security operations</h2>
        <p className="mt-2 text-sm text-slate-600">Current credential integrity and account-state records from the platform database.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
          <h3 className="text-lg font-semibold text-slate-900">Failed blockchain registrations</h3>
          <p className="text-sm text-slate-500">Credential records whose registration status is marked failed.</p>
        </div>
        {data.failedRegistrations.length === 0 ? (
          <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">No failed registrations are currently recorded.</p>
        ) : (
          <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200">
            <table className="min-w-[620px] w-full divide-y divide-slate-200 text-left">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                <tr><th className="px-4 py-4">Certificate</th><th className="px-4 py-4">Issuer</th><th className="px-4 py-4">Credential status</th><th className="px-4 py-4">Updated</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white text-sm text-slate-700">
                {data.failedRegistrations.map((record) => (
                  <tr key={record.id}>
                    <td className="px-4 py-4 font-mono font-medium text-slate-800">{record.certificateId}</td>
                    <td className="px-4 py-4">{record.issuerName}</td>
                    <td className="px-4 py-4">{record.status.replaceAll("_", " ")}</td>
                    <td className="px-4 py-4">{formatAdminDate(record.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-500">
            {data.pagination.total === 0
              ? "No failed registrations"
              : `Showing ${(data.pagination.page - 1) * data.pagination.pageSize + 1}–${(data.pagination.page - 1) * data.pagination.pageSize + data.failedRegistrations.length} of ${data.pagination.total} failed registrations`}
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
