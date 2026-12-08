import { useEffect, useState } from "react";
import { Activity, Database, RefreshCw, Server } from "lucide-react";
import AdminPageState from "./AdminPageState";
import { getSystemHealth, type SystemHealth } from "../../utils/adminDashboardApi";

interface HealthCheck {
  health: SystemHealth;
  checkedAt: string;
  responseTimeMs: number;
}

export default function AdminHealth() {
  const [check, setCheck] = useState<HealthCheck | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    void (async () => {
      setLoading(true);
      setError("");
      const startedAt = performance.now();
      try {
        const health = await getSystemHealth();
        if (active) {
          setCheck({
            health,
            checkedAt: new Date().toLocaleString(),
            responseTimeMs: Math.round(performance.now() - startedAt),
          });
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to reach the health endpoint.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [retry]);

  if (loading || error || !check) {
    return <AdminPageState loading={loading} error={error} onRetry={() => setRetry((value) => value + 1)} />;
  }

  const statusLabel = (available: boolean) => available ? "Available" : "Unavailable";
  const statusClass = (available: boolean) => available
    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
    : "bg-rose-50 text-rose-700 ring-1 ring-rose-200";

  return (
    <div className="space-y-6" style={{ fontFamily: "'Figtree', sans-serif" }}>
      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm shadow-slate-200/50">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-600">System Health</p>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">API and database readiness</h2>
            <p className="mt-2 text-sm text-slate-600">Live readiness check from the backend health endpoint.</p>
          </div>
          <button
            type="button"
            onClick={() => setRetry((value) => value + 1)}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" /> Refresh checks
          </button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {[
          { label: "API", value: statusLabel(check.health.status === "ok"), available: check.health.status === "ok", icon: Server },
          { label: "Database", value: statusLabel(check.health.database === "connected"), available: check.health.database === "connected", icon: Database },
          { label: "Health check response", value: `${check.responseTimeMs} ms`, available: true, icon: Activity },
        ].map(({ label, value, available, icon: Icon }) => (
          <div key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50">
            <div className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${available ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}><Icon className="h-5 w-5" /></div>
            <div className="mt-5 text-2xl font-bold text-slate-900">{value}</div>
            <div className="mt-1 text-sm font-medium text-slate-600">{label}</div>
          </div>
        ))}
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm shadow-slate-200/50">
        <h3 className="text-lg font-semibold text-slate-900">Service status</h3>
        <p className="mt-1 text-sm text-slate-500">Most recent backend readiness response.</p>
        <div className="mt-5 overflow-x-auto rounded-2xl border border-slate-200">
          <table className="min-w-[540px] w-full divide-y divide-slate-200 text-left">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              <tr><th className="px-4 py-4">Component</th><th className="px-4 py-4">Status</th><th className="px-4 py-4">Checked</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white text-sm text-slate-700">
              {[
                { label: "API", available: check.health.status === "ok" },
                { label: "PostgreSQL", available: check.health.database === "connected" },
              ].map(({ label, available }) => (
                <tr key={label}>
                  <td className="px-4 py-4 font-medium text-slate-800">{label}</td>
                  <td className="px-4 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(available)}`}>{statusLabel(available)}</span></td>
                  <td className="px-4 py-4">{check.checkedAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
